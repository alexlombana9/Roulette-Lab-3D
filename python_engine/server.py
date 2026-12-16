"""Internal HTTP analytics and simulation service written in Python 3.11.
Listens strictly on localhost (127.0.0.1) and is proxied by the Express server.
"""

from __future__ import annotations

import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict
from urllib.parse import parse_qs, urlparse

# Ensure sibling modules resolve cleanly regardless of cwd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from analytics import compute_session_analytics, run_monte_carlo, run_strategy_backtest
from database import LabDatabase
from roulette_core import (
    AMERICAN_WHEEL,
    DEFAULT_CONFIG,
    DEFAULT_PHYSICS,
    VALID_POCKETS,
    RouletteSimulationEngine,
    evaluate_bets,
)

PORT = int(os.environ.get("PYTHON_ENGINE_PORT", "8765"))
MAX_BODY_BYTES = 2 * 1024 * 1024  # 2 MB cap

db = LabDatabase()
sim_engine = RouletteSimulationEngine(db.get_config())
state_lock = threading.Lock()


def sanitize_config_update(current: Dict[str, Any], incoming: Dict[str, Any]) -> Dict[str, Any]:
    """Validate and merge incoming admin config update with safe numerical bounds."""
    updated = dict(current)

    if "engine" in incoming:
        eng = str(incoming["engine"])
        if eng not in ("csprng", "prng_mt", "prng_lcg", "physics"):
            raise ValueError("Motor de simulación no reconocido.")
        updated["engine"] = eng

    if "seed" in incoming:
        seed_val = int(incoming["seed"])
        updated["seed"] = max(0, min(2**32 - 1, seed_val))
        updated["prng_step"] = 0

    if "table_min" in incoming:
        updated["table_min"] = round(max(1.0, min(10_000.0, float(incoming["table_min"]))), 2)

    if "table_max" in incoming:
        updated["table_max"] = round(max(updated["table_min"], min(250_000.0, float(incoming["table_max"]))), 2)

    if "surrender_rule" in incoming:
        updated["surrender_rule"] = bool(incoming["surrender_rule"])

    if isinstance(incoming.get("physics"), dict):
        phys = dict(DEFAULT_PHYSICS)
        phys.update(updated.get("physics") or {})
        in_p = incoming["physics"]
        bounds = {
            "rotor_omega": (0.8, 6.0),
            "ball_omega": (7.0, 22.0),
            "track_friction": (0.6, 3.5),
            "rotor_friction": (0.01, 0.4),
            "drop_omega": (2.0, 6.5),
            "deflector_scatter": (0.2, 6.0),
            "wheel_tilt": (0.0, 1.0),
            "tilt_pocket": (0, 37),
        }
        for key, (lo, hi) in bounds.items():
            if key in in_p:
                val = int(in_p[key]) if key == "tilt_pocket" else float(in_p[key])
                phys[key] = max(lo, min(hi, val))
        updated["physics"] = phys

    if isinstance(incoming.get("bias_map"), dict):
        clean_bias: Dict[str, float] = {}
        for pocket_k, mult in incoming["bias_map"].items():
            p_str = str(pocket_k).strip()
            if p_str in VALID_POCKETS:
                m = round(max(0.1, min(10.0, float(mult))), 2)
                if abs(m - 1.0) > 0.01:
                    clean_bias[p_str] = m
        updated["bias_map"] = clean_bias

    return updated


class RouletteHTTPHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Keep stdout quiet except errors
        return

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length > MAX_BODY_BYTES:
            raise ValueError("Cuerpo de solicitud demasiado grande.")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Se esperaba un objeto JSON.")
        return data

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        qs = parse_qs(parsed.query)

        try:
            if path == "/health":
                self._send_json(200, {"status": "ok", "python": sys.version.split()[0], "wheel_pockets": 38})
                return

            if path == "/state":
                with state_lock:
                    session = db.get_active_session()
                    sessions = db.list_sessions()
                    config = db.get_config()
                    all_spins = db.get_session_spins(session["id"])
                    analytics = compute_session_analytics(all_spins)
                    self._send_json(
                        200,
                        {
                            "wheel_order": AMERICAN_WHEEL,
                            "session": session,
                            "sessions": sessions,
                            "config": config,
                            "recent_spins": all_spins[-50:][::-1],
                            "analytics": analytics,
                        },
                    )
                return

            if path == "/analytics":
                sid_param = qs.get("session_id", [None])[0]
                with state_lock:
                    sid = int(sid_param) if sid_param else db.get_active_session()["id"]
                    spins = db.get_session_spins(sid)
                    analytics = compute_session_analytics(spins)
                    self._send_json(
                        200,
                        {
                            "session_id": sid,
                            "analytics": analytics,
                            "recent_spins": spins[-80:][::-1],
                        },
                    )
                return

            if path == "/config":
                self._send_json(200, {"config": db.get_config()})
                return

            if path == "/experiments":
                self._send_json(200, {"experiments": db.list_experiments(40)})
                return

            if path == "/export":
                fmt = (qs.get("format", ["json"])[0] or "json").lower()
                if fmt not in ("csv", "json"):
                    fmt = "json"
                scope = (qs.get("scope", ["spins"])[0] or "spins").lower()
                if scope not in ("spins", "experiments", "all"):
                    scope = "spins"
                sid_param = qs.get("session_id", [None])[0]
                sid = int(sid_param) if sid_param else None
                ctype, filename, payload = db.export_data(fmt, scope, sid)
                body = payload.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            self._send_json(404, {"error": "Endpoint no encontrado"})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": f"Error interno del motor Python: {exc}"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")

        try:
            body = self._read_json_body()

            if path == "/spin":
                with state_lock:
                    session = db.get_active_session()
                    config = db.get_config()
                    raw_bets = body.get("bets", [])
                    if not isinstance(raw_bets, list):
                        raise ValueError("El campo 'bets' debe ser una lista.")
                    if len(raw_bets) > 120:
                        raise ValueError("Demasiadas apuestas en un solo giro.")

                    # Pre-check total stake against bankroll
                    total_stake = sum(float(b.get("amount", 0)) for b in raw_bets)
                    if total_stake > float(session["current_bankroll"]) + 1e-6:
                        raise ValueError("Saldo insuficiente para cubrir las apuestas colocadas.")

                    # Spin with active Python engine
                    outcome = sim_engine.spin_once(config)

                    # Persist updated PRNG step if deterministic engine
                    if config["engine"] in ("prng_mt", "prng_lcg"):
                        config["prng_step"] = outcome["prng_step"]
                        db.save_config(config)

                    payout = evaluate_bets(
                        bets=raw_bets,
                        winning_pocket=outcome["pocket"],
                        table_min=float(config["table_min"]),
                        table_max=float(config["table_max"]),
                        surrender_rule=bool(config["surrender_rule"]),
                    )

                    new_bankroll = round(float(session["current_bankroll"]) + payout["net_profit"], 2)
                    db.update_session_bankroll(session["id"], new_bankroll)

                    spin_record = db.record_spin(
                        session_id=session["id"],
                        pocket=outcome["pocket"],
                        wheel_index=outcome["wheel_index"],
                        color=outcome["color"],
                        engine=outcome["engine"],
                        total_wagered=payout["total_wagered"],
                        total_return=payout["total_return"],
                        net_profit=payout["net_profit"],
                        bets=payout["bets"],
                        kinematics=outcome["kinematics"],
                    )

                    updated_session = db.get_active_session()
                    all_spins = db.get_session_spins(updated_session["id"])
                    analytics = compute_session_analytics(all_spins)

                    self._send_json(
                        200,
                        {
                            "spin": spin_record,
                            "payout": payout,
                            "session": updated_session,
                            "config": config,
                            "recent_spins": all_spins[-50:][::-1],
                            "analytics": analytics,
                        },
                    )
                return

            if path == "/quick-spins":
                # Rapid batch of N automated observation spins recorded directly to active session
                count = max(1, min(1000, int(body.get("count", 50))))
                with state_lock:
                    session = db.get_active_session()
                    config = db.get_config()
                    for _ in range(count):
                        outcome = sim_engine.spin_once(config)
                        db.record_spin(
                            session_id=session["id"],
                            pocket=outcome["pocket"],
                            wheel_index=outcome["wheel_index"],
                            color=outcome["color"],
                            engine=outcome["engine"],
                            total_wagered=0.0,
                            total_return=0.0,
                            net_profit=0.0,
                            bets=[],
                            kinematics=outcome["kinematics"],
                        )
                    if config["engine"] in ("prng_mt", "prng_lcg"):
                        config["prng_step"] = outcome["prng_step"]
                        db.save_config(config)
                    updated_session = db.get_active_session()
                    all_spins = db.get_session_spins(updated_session["id"])
                    analytics = compute_session_analytics(all_spins)
                    self._send_json(
                        200,
                        {
                            "added": count,
                            "session": updated_session,
                            "recent_spins": all_spins[-50:][::-1],
                            "analytics": analytics,
                        },
                    )
                return

            if path == "/monte-carlo":
                config = db.get_config()
                result = run_monte_carlo(body, config)
                title = f"Monte Carlo {result['num_spins']:,} giros ({result['engine'].upper()})"
                exp = db.save_experiment(
                    kind="monte_carlo",
                    title=title,
                    params={
                        "num_spins": result["num_spins"],
                        "engine": result["engine"],
                        "bet_profile": result["bet_profile"],
                        "use_active_bias": result["use_active_bias"],
                    },
                    summary={
                        "empirical_rtp_pct": result["empirical_rtp_pct"],
                        "theoretical_rtp_pct": result["theoretical_rtp_pct"],
                        "chi_squared": result["chi_squared"],
                        "p_value": result["p_value"],
                        "net_profit": result["net_profit"],
                        "elapsed_ms": result["elapsed_ms"],
                    },
                )
                self._send_json(200, {"result": result, "experiment": exp})
                return

            if path == "/backtest":
                config = db.get_config()
                result = run_strategy_backtest(body, config)
                title = f"Backtest {len(result['results'])} estrategias × {result['num_sessions']} sesiones"
                exp = db.save_experiment(
                    kind="backtest",
                    title=title,
                    params={
                        "initial_bankroll": result["initial_bankroll"],
                        "base_bet": result["base_bet"],
                        "spins_per_session": result["spins_per_session"],
                        "num_sessions": result["num_sessions"],
                        "engine": result["engine"],
                    },
                    summary={
                        "strategies": [
                            {
                                "label": r["label"],
                                "avg_net_profit": r["avg_net_profit"],
                                "ruin_rate_pct": r["ruin_rate_pct"],
                                "roi_on_wagered_pct": r["roi_on_wagered_pct"],
                            }
                            for r in result["results"]
                        ],
                        "elapsed_ms": result["elapsed_ms"],
                    },
                )
                self._send_json(200, {"result": result, "experiment": exp})
                return

            if path == "/sessions":
                name = str(body.get("name", "Nueva Sesión de Estudio"))
                bankroll = float(body.get("initial_bankroll", 2500.0))
                with state_lock:
                    sess = db.create_session(name, bankroll, activate=True)
                    self._send_json(201, {"session": sess, "sessions": db.list_sessions()})
                return

            if path == "/sessions/activate":
                sid = int(body.get("session_id", 0))
                with state_lock:
                    sess = db.activate_session(sid)
                    spins = db.get_session_spins(sess["id"])
                    self._send_json(
                        200,
                        {
                            "session": sess,
                            "sessions": db.list_sessions(),
                            "recent_spins": spins[-50:][::-1],
                            "analytics": compute_session_analytics(spins),
                        },
                    )
                return

            if path == "/sessions/reset":
                sid = int(body.get("session_id", db.get_active_session()["id"]))
                new_bankroll = body.get("bankroll")
                clear_spins = bool(body.get("clear_spins", False))
                with state_lock:
                    sess = db.reset_session(
                        sid,
                        new_bankroll=float(new_bankroll) if new_bankroll is not None else None,
                        clear_spins=clear_spins,
                    )
                    spins = db.get_session_spins(sess["id"])
                    self._send_json(
                        200,
                        {
                            "session": sess,
                            "sessions": db.list_sessions(),
                            "recent_spins": spins[-50:][::-1],
                            "analytics": compute_session_analytics(spins),
                        },
                    )
                return

            self._send_json(404, {"error": "Endpoint POST no encontrado"})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": f"Error interno del motor Python: {exc}"})

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")
        try:
            body = self._read_json_body()
            if path == "/config":
                with state_lock:
                    current = db.get_config()
                    if body.get("reset_defaults"):
                        updated = dict(DEFAULT_CONFIG)
                    else:
                        updated = sanitize_config_update(current, body)
                    saved = db.save_config(updated)
                    sim_engine.sync_prng(saved)
                    self._send_json(200, {"config": saved})
                return
            self._send_json(404, {"error": "Endpoint PUT no encontrado"})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": f"Error interno del motor Python: {exc}"})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")
        try:
            if path.startswith("/sessions/"):
                sid = int(path.split("/")[-1])
                with state_lock:
                    db.delete_session(sid)
                    active = db.get_active_session()
                    spins = db.get_session_spins(active["id"])
                    self._send_json(
                        200,
                        {
                            "session": active,
                            "sessions": db.list_sessions(),
                            "recent_spins": spins[-50:][::-1],
                            "analytics": compute_session_analytics(spins),
                        },
                    )
                return
            self._send_json(404, {"error": "Endpoint DELETE no encontrado"})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": f"Error interno del motor Python: {exc}"})


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", PORT), RouletteHTTPHandler)
    print(f"[python_engine] American Roulette Analytics Server listening on 127.0.0.1:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
