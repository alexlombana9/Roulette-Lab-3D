"""Local SQLite persistence layer managed by Python 3.11 (parameterized queries only)
plus CSV and JSON export generators.
"""

from __future__ import annotations

import csv
import io
import json
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from roulette_core import DEFAULT_CONFIG

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "roulette_lab.db")


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class LabDatabase:
    def __init__(self, db_path: str = DB_PATH) -> None:
        os.makedirs(os.path.dirname(db_path), exist_ok=True)
        self.db_path = db_path
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    initial_bankroll REAL NOT NULL,
                    current_bankroll REAL NOT NULL,
                    is_active INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS table_config (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    config_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS spins (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER NOT NULL,
                    spin_number INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    pocket TEXT NOT NULL,
                    wheel_index INTEGER NOT NULL,
                    color TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    total_wagered REAL NOT NULL DEFAULT 0,
                    total_return REAL NOT NULL DEFAULT 0,
                    net_profit REAL NOT NULL DEFAULT 0,
                    bets_json TEXT NOT NULL DEFAULT '[]',
                    kinematics_json TEXT NOT NULL DEFAULT '{}',
                    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_spins_session ON spins(session_id, id);

                CREATE TABLE IF NOT EXISTS experiments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    params_json TEXT NOT NULL,
                    summary_json TEXT NOT NULL
                );
                """
            )

            # Seed default config if empty
            row = conn.execute("SELECT id FROM table_config WHERE id = 1").fetchone()
            if not row:
                conn.execute(
                    "INSERT INTO table_config (id, config_json, updated_at) VALUES (1, ?, ?)",
                    (json.dumps(DEFAULT_CONFIG), utc_now()),
                )

            # Seed default session if none exists
            sess = conn.execute("SELECT id FROM sessions LIMIT 1").fetchone()
            if not sess:
                conn.execute(
                    """
                    INSERT INTO sessions (name, created_at, initial_bankroll, current_bankroll, is_active)
                    VALUES (?, ?, ?, ?, 1)
                    """,
                    ("Sesión Principal — Las Vegas 00", utc_now(), 2500.0, 2500.0),
                )

    def get_config(self) -> Dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute("SELECT config_json FROM table_config WHERE id = 1").fetchone()
            cfg = json.loads(row["config_json"]) if row else dict(DEFAULT_CONFIG)
            # Ensure all keys present
            merged = dict(DEFAULT_CONFIG)
            merged.update(cfg)
            phys = dict(DEFAULT_CONFIG["physics"])
            phys.update(cfg.get("physics") or {})
            merged["physics"] = phys
            merged["bias_map"] = dict(cfg.get("bias_map") or {})
            return merged

    def save_config(self, config: Dict[str, Any]) -> Dict[str, Any]:
        with self._connect() as conn:
            conn.execute(
                "UPDATE table_config SET config_json = ?, updated_at = ? WHERE id = 1",
                (json.dumps(config), utc_now()),
            )
        return self.get_config()

    def list_sessions(self) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT s.*, COUNT(sp.id) AS spin_count
                FROM sessions s
                LEFT JOIN spins sp ON sp.session_id = s.id
                GROUP BY s.id
                ORDER BY s.is_active DESC, s.id DESC
                """
            ).fetchall()
            return [dict(r) for r in rows]

    def get_active_session(self) -> Dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT s.*, COUNT(sp.id) AS spin_count
                FROM sessions s
                LEFT JOIN spins sp ON sp.session_id = s.id
                WHERE s.is_active = 1
                GROUP BY s.id
                LIMIT 1
                """
            ).fetchone()
            if row:
                return dict(row)
            first = conn.execute("SELECT id FROM sessions ORDER BY id ASC LIMIT 1").fetchone()
            if first:
                conn.execute("UPDATE sessions SET is_active = 1 WHERE id = ?", (first["id"],))
                return self.get_active_session()
            return self.create_session("Sesión Principal — Las Vegas 00", 2500.0, activate=True)

    def create_session(self, name: str, initial_bankroll: float, activate: bool = True) -> Dict[str, Any]:
        clean_name = name.strip()[:80] or "Sesión de Investigación"
        bankroll = max(10.0, min(10_000_000.0, float(initial_bankroll)))
        with self._connect() as conn:
            if activate:
                conn.execute("UPDATE sessions SET is_active = 0")
            cur = conn.execute(
                """
                INSERT INTO sessions (name, created_at, initial_bankroll, current_bankroll, is_active)
                VALUES (?, ?, ?, ?, ?)
                """,
                (clean_name, utc_now(), bankroll, bankroll, 1 if activate else 0),
            )
            sess_id = cur.lastrowid
            row = conn.execute(
                "SELECT *, 0 AS spin_count FROM sessions WHERE id = ?", (sess_id,)
            ).fetchone()
            return dict(row)

    def activate_session(self, session_id: int) -> Dict[str, Any]:
        with self._connect() as conn:
            exists = conn.execute("SELECT id FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if not exists:
                raise ValueError("Sesión no encontrada.")
            conn.execute("UPDATE sessions SET is_active = 0")
            conn.execute("UPDATE sessions SET is_active = 1 WHERE id = ?", (session_id,))
        return self.get_active_session()

    def update_session_bankroll(self, session_id: int, new_bankroll: float) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE sessions SET current_bankroll = ? WHERE id = ?",
                (round(max(0.0, float(new_bankroll)), 2), session_id),
            )

    def reset_session(self, session_id: int, new_bankroll: Optional[float] = None, clear_spins: bool = False) -> Dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if not row:
                raise ValueError("Sesión no encontrada.")
            bankroll = float(new_bankroll) if new_bankroll is not None else float(row["initial_bankroll"])
            bankroll = max(10.0, min(10_000_000.0, bankroll))
            conn.execute(
                "UPDATE sessions SET current_bankroll = ?, initial_bankroll = ? WHERE id = ?",
                (bankroll, bankroll if clear_spins else row["initial_bankroll"], session_id),
            )
            if clear_spins:
                conn.execute("DELETE FROM spins WHERE session_id = ?", (session_id,))
        return self.get_active_session()

    def delete_session(self, session_id: int) -> None:
        with self._connect() as conn:
            count = conn.execute("SELECT COUNT(*) AS c FROM sessions").fetchone()["c"]
            if count <= 1:
                raise ValueError("Debe permanecer al menos una sesión activa en el laboratorio.")
            conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
            active = conn.execute("SELECT id FROM sessions WHERE is_active = 1").fetchone()
            if not active:
                first = conn.execute("SELECT id FROM sessions ORDER BY id DESC LIMIT 1").fetchone()
                if first:
                    conn.execute("UPDATE sessions SET is_active = 1 WHERE id = ?", (first["id"],))

    def record_spin(
        self,
        session_id: int,
        pocket: str,
        wheel_index: int,
        color: str,
        engine: str,
        total_wagered: float,
        total_return: float,
        net_profit: float,
        bets: List[Dict[str, Any]],
        kinematics: Dict[str, Any],
    ) -> Dict[str, Any]:
        with self._connect() as conn:
            max_num = conn.execute(
                "SELECT COALESCE(MAX(spin_number), 0) AS m FROM spins WHERE session_id = ?",
                (session_id,),
            ).fetchone()["m"]
            spin_num = int(max_num) + 1
            now = utc_now()
            cur = conn.execute(
                """
                INSERT INTO spins (
                    session_id, spin_number, created_at, pocket, wheel_index, color,
                    engine, total_wagered, total_return, net_profit, bets_json, kinematics_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    session_id,
                    spin_num,
                    now,
                    pocket,
                    wheel_index,
                    color,
                    engine,
                    round(total_wagered, 2),
                    round(total_return, 2),
                    round(net_profit, 2),
                    json.dumps(bets),
                    json.dumps(kinematics),
                ),
            )
            spin_id = cur.lastrowid
            return {
                "id": spin_id,
                "session_id": session_id,
                "spin_number": spin_num,
                "created_at": now,
                "pocket": pocket,
                "wheel_index": wheel_index,
                "color": color,
                "engine": engine,
                "total_wagered": round(total_wagered, 2),
                "total_return": round(total_return, 2),
                "net_profit": round(net_profit, 2),
                "bets": bets,
                "kinematics": kinematics,
            }

    def get_session_spins(self, session_id: int, limit: Optional[int] = None) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            if limit is not None:
                rows = conn.execute(
                    """
                    SELECT * FROM (
                        SELECT * FROM spins WHERE session_id = ? ORDER BY id DESC LIMIT ?
                    ) ORDER BY id ASC
                    """,
                    (session_id, int(limit)),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM spins WHERE session_id = ? ORDER BY id ASC",
                    (session_id,),
                ).fetchall()
            out: List[Dict[str, Any]] = []
            for r in rows:
                d = dict(r)
                d["bets"] = json.loads(d.pop("bets_json", "[]"))
                d["kinematics"] = json.loads(d.pop("kinematics_json", "{}"))
                out.append(d)
            return out

    def save_experiment(self, kind: str, title: str, params: Dict[str, Any], summary: Dict[str, Any]) -> Dict[str, Any]:
        now = utc_now()
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO experiments (kind, title, created_at, params_json, summary_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                (kind, title[:120], now, json.dumps(params), json.dumps(summary)),
            )
            return {
                "id": cur.lastrowid,
                "kind": kind,
                "title": title[:120],
                "created_at": now,
                "params": params,
                "summary": summary,
            }

    def list_experiments(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM experiments ORDER BY id DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
            out: List[Dict[str, Any]] = []
            for r in rows:
                d = dict(r)
                d["params"] = json.loads(d.pop("params_json", "{}"))
                d["summary"] = json.loads(d.pop("summary_json", "{}"))
                out.append(d)
            return out

    def export_data(self, fmt: str, scope: str, session_id: Optional[int] = None) -> tuple[str, str, str]:
        """Return (content_type, filename, payload_str) for CSV or JSON export."""
        active = self.get_active_session()
        sid = session_id or active["id"]
        spins = self.get_session_spins(sid)
        experiments = self.list_experiments(100)

        if fmt == "csv":
            buf = io.StringIO()
            writer = csv.writer(buf)
            if scope == "experiments":
                writer.writerow(["id", "kind", "title", "created_at", "params_json", "summary_json"])
                for e in experiments:
                    writer.writerow([
                        e["id"], e["kind"], e["title"], e["created_at"],
                        json.dumps(e["params"], ensure_ascii=False),
                        json.dumps(e["summary"], ensure_ascii=False),
                    ])
                return "text/csv; charset=utf-8", f"roulette_experiments_{sid}.csv", buf.getvalue()

            writer.writerow([
                "spin_number", "created_at", "pocket", "wheel_index", "color",
                "engine", "total_wagered", "total_return", "net_profit", "deflector_index", "bounce_hops"
            ])
            for sp in spins:
                kin = sp.get("kinematics") or {}
                writer.writerow([
                    sp["spin_number"], sp["created_at"], sp["pocket"], sp["wheel_index"],
                    sp["color"], sp["engine"], sp["total_wagered"], sp["total_return"],
                    sp["net_profit"], kin.get("deflector_index", ""), kin.get("bounce_hops", ""),
                ])
            return "text/csv; charset=utf-8", f"roulette_spins_session_{sid}.csv", buf.getvalue()

        payload = {
            "exported_at": utc_now(),
            "session": active,
            "config": self.get_config(),
            "spins": spins if scope in ("spins", "all") else [],
            "experiments": experiments if scope in ("experiments", "all") else [],
        }
        return (
            "application/json; charset=utf-8",
            f"roulette_lab_export_{sid}.json",
            json.dumps(payload, indent=2, ensure_ascii=False),
        )
