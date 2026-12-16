"""Core American Roulette rules, exact Las Vegas wheel geometry, payout engine,
and interchangeable Python simulation engines (CSPRNG, Mersenne Twister, LCG, Physics).
"""

from __future__ import annotations

import math
import random
import secrets
from typing import Any, Dict, List, Optional, Tuple

# Exact Las Vegas American Roulette physical wheel sequence (clockwise, 38 pockets)
AMERICAN_WHEEL: List[str] = [
    "0", "28", "9", "26", "30", "11", "7", "20", "32", "17",
    "5", "22", "34", "15", "3", "24", "36", "13", "1",
    "00", "27", "10", "25", "29", "12", "8", "19", "31", "18",
    "6", "21", "33", "16", "4", "23", "35", "14", "2",
]

POCKET_TO_INDEX: Dict[str, int] = {p: i for i, p in enumerate(AMERICAN_WHEEL)}
VALID_POCKETS = set(AMERICAN_WHEEL)

RED_NUMBERS = {
    "1", "3", "5", "7", "9", "12", "14", "16", "18",
    "19", "21", "23", "25", "27", "30", "32", "34", "36",
}
BLACK_NUMBERS = {
    "2", "4", "6", "8", "10", "11", "13", "15", "17",
    "20", "22", "24", "26", "28", "29", "31", "33", "35",
}
GREEN_NUMBERS = {"0", "00"}

# Standard table columns (rows on standard horizontal roulette felt)
COL_1 = {str(n) for n in range(1, 37, 3)}  # 1, 4, 7, ..., 34
COL_2 = {str(n) for n in range(2, 37, 3)}  # 2, 5, 8, ..., 35
COL_3 = {str(n) for n in range(3, 37, 3)}  # 3, 6, 9, ..., 36

DOZEN_1 = {str(n) for n in range(1, 13)}
DOZEN_2 = {str(n) for n in range(13, 25)}
DOZEN_3 = {str(n) for n in range(25, 37)}

LOW_NUMBERS = {str(n) for n in range(1, 19)}
HIGH_NUMBERS = {str(n) for n in range(19, 37)}
EVEN_NUMBERS = {str(n) for n in range(2, 37, 2)}
ODD_NUMBERS = {str(n) for n in range(1, 37, 2)}
BASKET_NUMBERS = {"0", "00", "1", "2", "3"}

BET_PAYOUT_MULTIPLIER: Dict[str, int] = {
    "straight": 35,
    "split": 17,
    "street": 11,
    "corner": 8,
    "basket": 6,
    "sixline": 5,
    "dozen": 2,
    "column": 2,
    "even_money": 1,
}

DEFAULT_PHYSICS: Dict[str, float] = {
    "rotor_omega": 2.45,       # Initial rotor angular speed (rad/s)
    "ball_omega": 13.5,        # Initial ball counter-rotation speed (rad/s)
    "track_friction": 1.65,    # Deceleration rate on upper ball track (rad/s^2)
    "rotor_friction": 0.08,    # Gentle rotor damping (rad/s^2)
    "drop_omega": 4.2,         # Critical ball speed at which it drops from rim
    "deflector_scatter": 1.8,  # Pocket dispersion sigma after hitting a diamond
    "wheel_tilt": 0.0,         # Mechanical wheel tilt amplitude (0.0 = perfectly level)
    "tilt_pocket": 0,          # Index (0-37) of lowest gravity point when tilted
}

DEFAULT_CONFIG: Dict[str, Any] = {
    "engine": "physics",       # csprng | prng_mt | prng_lcg | physics
    "seed": 20260417,
    "prng_step": 0,
    "table_min": 1.0,
    "table_max": 5000.0,
    "surrender_rule": False,   # Atlantic City Surrender (50% back on even-money when 0/00)
    "physics": dict(DEFAULT_PHYSICS),
    "bias_map": {},            # Dict[pocket_str, float weight multiplier > 0, default 1.0]
}


def get_pocket_color(pocket: str) -> str:
    if pocket in RED_NUMBERS:
        return "red"
    if pocket in BLACK_NUMBERS:
        return "black"
    return "green"


def get_pocket_metadata(pocket: str) -> Dict[str, Any]:
    idx = POCKET_TO_INDEX[pocket]
    color = get_pocket_color(pocket)
    is_zero = pocket in GREEN_NUMBERS
    num = None if is_zero else int(pocket)
    dozen = 0 if is_zero else ((num - 1) // 12 + 1)
    column = 0 if is_zero else ((num - 1) % 3 + 1)
    parity = "zero" if is_zero else ("even" if num % 2 == 0 else "odd")
    half = "zero" if is_zero else ("low" if num <= 18 else "high")
    return {
        "pocket": pocket,
        "wheel_index": idx,
        "color": color,
        "number": num,
        "dozen": dozen,
        "column": column,
        "parity": parity,
        "half": half,
    }


def resolve_bet_targets(bet: Dict[str, Any]) -> Tuple[str, set, int]:
    """Validate and resolve a bet dictionary into (bet_type, winning_pockets_set, payout_ratio)."""
    bet_type = str(bet.get("type", "")).lower().strip()
    if bet_type not in BET_PAYOUT_MULTIPLIER:
        raise ValueError(f"Tipo de apuesta no válido: {bet_type}")

    payout = BET_PAYOUT_MULTIPLIER[bet_type]
    selection = bet.get("selection")
    numbers = bet.get("numbers")

    if bet_type == "even_money":
        key = str(selection or "").lower().strip()
        mapping = {
            "red": RED_NUMBERS,
            "black": BLACK_NUMBERS,
            "even": EVEN_NUMBERS,
            "odd": ODD_NUMBERS,
            "low": LOW_NUMBERS,
            "high": HIGH_NUMBERS,
        }
        if key not in mapping:
            raise ValueError(f"Selección de suerte sencilla no válida: {key}")
        return bet_type, mapping[key], payout

    if bet_type == "dozen":
        key = str(selection or "").lower().strip()
        mapping = {"1st12": DOZEN_1, "2nd12": DOZEN_2, "3rd12": DOZEN_3}
        if key not in mapping:
            raise ValueError(f"Docena no válida: {key}")
        return bet_type, mapping[key], payout

    if bet_type == "column":
        key = str(selection or "").lower().strip()
        mapping = {"col1": COL_1, "col2": COL_2, "col3": COL_3}
        if key not in mapping:
            raise ValueError(f"Columna no válida: {key}")
        return bet_type, mapping[key], payout

    if bet_type == "basket":
        return bet_type, BASKET_NUMBERS, payout

    if not isinstance(numbers, list) or not numbers:
        if selection is not None:
            numbers = [str(selection)]
        else:
            raise ValueError("La apuesta interna debe incluir los números cubiertos.")

    pocket_set = {str(n).strip() for n in numbers}
    if not pocket_set.issubset(VALID_POCKETS):
        raise ValueError("La apuesta contiene casillas inexistentes.")

    expected_sizes = {
        "straight": 1,
        "split": 2,
        "street": 3,
        "corner": 4,
        "sixline": 6,
    }
    if len(pocket_set) != expected_sizes[bet_type]:
        raise ValueError(
            f"La apuesta '{bet_type}' requiere exactamente {expected_sizes[bet_type]} números."
        )

    return bet_type, pocket_set, payout


def evaluate_bets(
    bets: List[Dict[str, Any]],
    winning_pocket: str,
    table_min: float,
    table_max: float,
    surrender_rule: bool = False,
) -> Dict[str, Any]:
    """Validate all bets and compute exact casino payout breakdown."""
    total_wagered = 0.0
    total_return = 0.0
    evaluated: List[Dict[str, Any]] = []

    is_zero = winning_pocket in GREEN_NUMBERS

    for raw_bet in bets:
        amount = float(raw_bet.get("amount", 0))
        if not math.isfinite(amount) or amount <= 0:
            raise ValueError("El monto de cada apuesta debe ser positivo.")
        if amount < table_min or amount > table_max:
            raise ValueError(
                f"Cada apuesta debe estar entre ${table_min:,.2f} y ${table_max:,.2f}."
            )

        bet_type, target_set, payout_ratio = resolve_bet_targets(raw_bet)
        total_wagered += amount

        won = winning_pocket in target_set
        surrendered = False
        gross_return = 0.0
        if won:
            gross_return = amount * (payout_ratio + 1)
        elif surrender_rule and bet_type == "even_money" and is_zero:
            surrendered = True
            gross_return = amount * 0.5

        total_return += gross_return
        evaluated.append(
            {
                "id": str(raw_bet.get("id", "")),
                "label": str(raw_bet.get("label", raw_bet.get("selection", bet_type))),
                "type": bet_type,
                "selection": raw_bet.get("selection"),
                "numbers": sorted(target_set, key=lambda x: POCKET_TO_INDEX[x]),
                "amount": round(amount, 2),
                "payout_ratio": f"{payout_ratio}:1",
                "won": won,
                "surrendered": surrendered,
                "gross_return": round(gross_return, 2),
                "net_profit": round(gross_return - amount, 2),
            }
        )

    return {
        "total_wagered": round(total_wagered, 2),
        "total_return": round(total_return, 2),
        "net_profit": round(total_return - total_wagered, 2),
        "bets": evaluated,
    }


class LCGGenerator:
    """Classical 32-bit Linear Congruential Generator (Numerical Recipes parameters)
    included for educational comparison against Mersenne Twister and CSPRNG.
    """

    MOD = 2**32
    A = 1664525
    C = 1013904223

    def __init__(self, seed: int, steps: int = 0) -> None:
        self.state = int(seed) % self.MOD
        for _ in range(steps):
            self.next_uint32()

    def next_uint32(self) -> int:
        self.state = (self.A * self.state + self.C) % self.MOD
        return self.state

    def random(self) -> float:
        return self.next_uint32() / self.MOD


def build_pocket_weights(
    bias_map: Optional[Dict[str, float]] = None,
    wheel_tilt: float = 0.0,
    tilt_pocket: int = 0,
) -> List[float]:
    """Build normalized probability weights across the 38 physical pockets."""
    weights = [1.0] * 38
    if bias_map:
        for pocket_str, mult in bias_map.items():
            if pocket_str in POCKET_TO_INDEX:
                m = max(0.05, min(20.0, float(mult)))
                weights[POCKET_TO_INDEX[pocket_str]] *= m

    if wheel_tilt > 0.001:
        clamped_tilt = max(0.0, min(1.0, float(wheel_tilt)))
        center = int(tilt_pocket) % 38
        for i in range(38):
            angular_dist = 2.0 * math.pi * ((i - center) / 38.0)
            # Cosine gravitational well around the lowest pocket of a tilted wheel
            tilt_factor = 1.0 + clamped_tilt * 1.45 * math.cos(angular_dist)
            weights[i] *= max(0.2, tilt_factor)

    return weights


def weighted_choice_index(u: float, weights: List[float]) -> int:
    total = sum(weights)
    target = u * total
    acc = 0.0
    for i, w in enumerate(weights):
        acc += w
        if target <= acc:
            return i
    return 37


def gaussian_from_uniforms(u1: float, u2: float) -> float:
    u1_safe = max(1e-12, min(1.0 - 1e-12, u1))
    return math.sqrt(-2.0 * math.log(u1_safe)) * math.cos(2.0 * math.pi * u2)


class RouletteSimulationEngine:
    """Stateful simulation engine supporting CSPRNG, deterministic PRNGs, and 3D wheel physics."""

    def __init__(self, config: Optional[Dict[str, Any]] = None) -> None:
        self.sys_rng = secrets.SystemRandom()
        self.mt_rng = random.Random()
        self.lcg_rng = LCGGenerator(DEFAULT_CONFIG["seed"])
        self._last_seed: Optional[int] = None
        self._last_step: int = -1
        self.sync_prng(config or DEFAULT_CONFIG)

    def sync_prng(self, config: Dict[str, Any]) -> None:
        seed = int(config.get("seed", DEFAULT_CONFIG["seed"]))
        step = int(config.get("prng_step", 0))
        if seed != self._last_seed or step != self._last_step:
            self.mt_rng = random.Random(seed)
            for _ in range(step):
                self.mt_rng.random()
            self.lcg_rng = LCGGenerator(seed, steps=step)
            self._last_seed = seed
            self._last_step = step

    def _uniform(self, engine: str) -> float:
        if engine == "prng_mt":
            self._last_step += 1
            return self.mt_rng.random()
        if engine == "prng_lcg":
            self._last_step += 1
            return self.lcg_rng.random()
        return self.sys_rng.random()

    def spin_once(self, config: Dict[str, Any]) -> Dict[str, Any]:
        """Execute a single American Roulette spin and return exact pocket + 3D kinematics."""
        self.sync_prng(config)
        engine = str(config.get("engine", "physics"))
        physics = dict(DEFAULT_PHYSICS)
        physics.update(config.get("physics") or {})
        bias_map = config.get("bias_map") or {}

        has_bias = any(abs(float(v) - 1.0) > 1e-4 for v in bias_map.values())
        tilt = float(physics.get("wheel_tilt", 0.0)) if engine == "physics" else 0.0
        tilt_pocket = int(physics.get("tilt_pocket", 0)) % 38

        if engine == "physics":
            # Full rotational kinematics + 8 diamond deflectors + pocket bounce
            u_r = self.sys_rng.random()
            u_b = self.sys_rng.random()
            u_start_r = self.sys_rng.random()
            u_start_b = self.sys_rng.random()

            rotor_omega = max(0.8, float(physics["rotor_omega"]) * (0.92 + 0.16 * u_r))
            ball_omega = max(6.0, float(physics["ball_omega"]) * (0.93 + 0.14 * u_b))
            track_friction = max(0.5, float(physics["track_friction"]))
            rotor_friction = max(0.01, float(physics["rotor_friction"]))
            drop_omega = max(1.8, min(ball_omega - 1.5, float(physics["drop_omega"])))
            scatter_sigma = max(0.2, float(physics["deflector_scatter"]))

            # Time on upper track until ball loses centrifugal hold and drops
            drop_time = max(1.6, min(4.2, (ball_omega - drop_omega) / track_friction))
            settle_time = 1.45 + 0.45 * self.sys_rng.random()
            total_duration = drop_time + settle_time

            rotor_start = u_start_r * 2.0 * math.pi
            ball_start = u_start_b * 2.0 * math.pi

            # Rotor turns counter-clockwise (+), ball orbits clockwise (-)
            rotor_angle_at_drop = rotor_start + rotor_omega * drop_time - 0.5 * rotor_friction * (drop_time ** 2)
            ball_angle_at_drop = ball_start - (ball_omega * drop_time - 0.5 * track_friction * (drop_time ** 2))

            # Nearest of the 8 diamond deflectors (spaced every 45 deg)
            norm_ball_drop = ball_angle_at_drop % (2.0 * math.pi)
            deflector_idx = int(round(norm_ball_drop / (math.pi / 4.0))) % 8

            # Relative landing pocket before bounce scatter
            rel_angle = (ball_angle_at_drop - rotor_angle_at_drop) % (2.0 * math.pi)
            raw_pocket_idx = int(round((rel_angle / (2.0 * math.pi)) * 38.0)) % 38

            # Deflector & fret stochastic bounce (Gaussian pocket hops)
            z = gaussian_from_uniforms(self.sys_rng.random(), self.sys_rng.random())
            bounce_hops = int(round(z * scatter_sigma))
            candidate_idx = (raw_pocket_idx + bounce_hops) % 38

            # Apply mechanical tilt / explicit bias attraction if configured
            if has_bias or tilt > 0.001:
                weights = build_pocket_weights(bias_map, wheel_tilt=tilt, tilt_pocket=tilt_pocket)
                # Blend physical candidate with mechanical bias well
                bias_strength = min(0.85, tilt * 0.6 + (0.55 if has_bias else 0.0))
                if self.sys_rng.random() < bias_strength:
                    final_idx = weighted_choice_index(self.sys_rng.random(), weights)
                else:
                    final_idx = candidate_idx
            else:
                final_idx = candidate_idx

            kinematics = {
                "engine": "physics",
                "rotor_start_angle": round(rotor_start, 4),
                "rotor_omega": round(rotor_omega, 3),
                "rotor_friction": round(rotor_friction, 3),
                "ball_start_angle": round(ball_start, 4),
                "ball_omega": round(ball_omega, 3),
                "track_friction": round(track_friction, 3),
                "drop_time": round(drop_time, 3),
                "settle_time": round(settle_time, 3),
                "total_duration": round(total_duration, 3),
                "deflector_index": deflector_idx,
                "bounce_hops": bounce_hops,
                "wheel_tilt": round(tilt, 3),
                "final_pocket_index": final_idx,
            }
        else:
            # CSPRNG, Mersenne Twister, or LCG
            weights = build_pocket_weights(bias_map)
            u = self._uniform(engine)
            if has_bias:
                final_idx = weighted_choice_index(u, weights)
            else:
                final_idx = min(37, int(u * 38.0))

            # Generate realistic visual kinematics so 3D wheel lands cleanly on final_idx
            drop_time = round(2.1 + 0.9 * self.sys_rng.random(), 3)
            settle_time = round(1.35 + 0.35 * self.sys_rng.random(), 3)
            kinematics = {
                "engine": engine,
                "seed": int(config.get("seed", DEFAULT_CONFIG["seed"])) if engine != "csprng" else None,
                "prng_step": self._last_step if engine != "csprng" else None,
                "uniform_sample": round(u, 8),
                "rotor_start_angle": round(self.sys_rng.random() * 2.0 * math.pi, 4),
                "rotor_omega": round(2.2 + 0.5 * self.sys_rng.random(), 3),
                "rotor_friction": 0.08,
                "ball_start_angle": round(self.sys_rng.random() * 2.0 * math.pi, 4),
                "ball_omega": round(12.5 + 2.2 * self.sys_rng.random(), 3),
                "track_friction": 1.65,
                "drop_time": drop_time,
                "settle_time": settle_time,
                "total_duration": round(drop_time + settle_time, 3),
                "deflector_index": final_idx % 8,
                "bounce_hops": (final_idx % 5) - 2,
                "wheel_tilt": 0.0,
                "final_pocket_index": final_idx,
            }

        pocket = AMERICAN_WHEEL[final_idx]
        meta = get_pocket_metadata(pocket)
        return {
            **meta,
            "engine": engine,
            "prng_step": self._last_step,
            "kinematics": kinematics,
        }


def fast_batch_draw(
    num_spins: int,
    engine: str,
    seed: int,
    bias_map: Optional[Dict[str, float]] = None,
    physics: Optional[Dict[str, float]] = None,
) -> List[int]:
    """High-speed pure-Python spin generator for Monte Carlo & Strategy Backtesting (up to 250k spins)."""
    phys = dict(DEFAULT_PHYSICS)
    if physics:
        phys.update(physics)
    tilt = float(phys.get("wheel_tilt", 0.0)) if engine == "physics" else 0.0
    tilt_pocket = int(phys.get("tilt_pocket", 0)) % 38
    has_bias = bool(bias_map and any(abs(float(v) - 1.0) > 1e-4 for v in bias_map.values())) or tilt > 0.001

    weights = build_pocket_weights(bias_map, wheel_tilt=tilt, tilt_pocket=tilt_pocket)
    # Build CDF for O(log 38) fast sampling
    total_w = sum(weights)
    cdf: List[float] = []
    acc = 0.0
    for w in weights:
        acc += w / total_w
        cdf.append(acc)
    cdf[-1] = 1.0

    import bisect

    if engine == "csprng":
        rng = secrets.SystemRandom()
        if not has_bias:
            return [rng.randrange(38) for _ in range(num_spins)]
        return [bisect.bisect_left(cdf, rng.random()) for _ in range(num_spins)]

    if engine == "prng_mt":
        rng_mt = random.Random(seed)
        if not has_bias:
            return [rng_mt.randrange(38) for _ in range(num_spins)]
        return [bisect.bisect_left(cdf, rng_mt.random()) for _ in range(num_spins)]

    if engine == "prng_lcg":
        lcg = LCGGenerator(seed)
        if not has_bias:
            return [min(37, int(lcg.random() * 38.0)) for _ in range(num_spins)]
        return [bisect.bisect_left(cdf, lcg.random()) for _ in range(num_spins)]

    # Physics batch mode: models deflector scatter + gravitational tilt / pocket bias
    rng_phys = random.Random(seed if seed else None) if seed else secrets.SystemRandom()
    if not has_bias:
        # Level physical wheel with realistic deflector dispersion converges to uniform
        scatter = max(0.3, float(phys.get("deflector_scatter", 1.8)))
        out = []
        pos = rng_phys.randrange(38)
        for _ in range(num_spins):
            # Rotor + ball advance with realistic launch jitter + deflector bounce
            step = int(round(rng_phys.gauss(19.0, 6.5 + scatter)))
            pos = (pos + step) % 38
            out.append(pos)
        return out

    # Biased / tilted physical wheel
    return [bisect.bisect_left(cdf, rng_phys.random()) for _ in range(num_spins)]
