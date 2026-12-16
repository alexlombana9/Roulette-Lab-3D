"""Statistical analysis engine, Monte Carlo simulator, and 7-strategy Backtester
in pure Python 3.11 for American Roulette research.
"""

from __future__ import annotations

import math
import statistics
import time
from typing import Any, Dict, List, Optional

from roulette_core import (
    AMERICAN_WHEEL,
    BASKET_NUMBERS,
    BLACK_NUMBERS,
    COL_1,
    COL_2,
    COL_3,
    DOZEN_1,
    DOZEN_2,
    DOZEN_3,
    EVEN_NUMBERS,
    GREEN_NUMBERS,
    HIGH_NUMBERS,
    LOW_NUMBERS,
    ODD_NUMBERS,
    POCKET_TO_INDEX,
    RED_NUMBERS,
    fast_batch_draw,
    get_pocket_color,
)


def _regularized_gamma_p(a: float, x: float) -> float:
    """Lower regularized incomplete gamma P(a, x) via series expansion (x < a + 1)."""
    if x <= 0.0:
        return 0.0
    gln = math.lgamma(a)
    ap = a
    term = 1.0 / a
    total = term
    for _ in range(300):
        ap += 1.0
        term *= x / ap
        total += term
        if abs(term) < abs(total) * 1e-12:
            break
    return total * math.exp(-x + a * math.log(x) - gln)


def _regularized_gamma_q(a: float, x: float) -> float:
    """Upper regularized incomplete gamma Q(a, x) via Lentz continued fraction (x >= a + 1)."""
    gln = math.lgamma(a)
    b = x + 1.0 - a
    c = 1.0 / 1e-30
    d = 1.0 / b
    h = d
    for i in range(1, 300):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < 1e-30:
            d = 1e-30
        c = b + an / c
        if abs(c) < 1e-30:
            c = 1e-30
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-12:
            break
    return math.exp(-x + a * math.log(x) - gln) * h


def chi2_p_value(chi2_stat: float, df: int = 37) -> float:
    """Exact upper-tail p-value P(X >= chi2_stat) for Chi-squared distribution."""
    if chi2_stat <= 0.0:
        return 1.0
    a = df / 2.0
    x = chi2_stat / 2.0
    if x < a + 1.0:
        return max(0.0, min(1.0, 1.0 - _regularized_gamma_p(a, x)))
    return max(0.0, min(1.0, _regularized_gamma_q(a, x)))


def normal_two_tailed_p(z: float) -> float:
    return math.erfc(abs(z) / math.sqrt(2.0))


def wald_wolfowitz_runs_test(binary_seq: List[int]) -> Dict[str, Any]:
    """Perform Wald-Wolfowitz runs test for sequential independence on a binary sequence (0/1)."""
    n = len(binary_seq)
    if n < 6:
        return {
            "sample_size": n,
            "runs": 0,
            "expected_runs": 0.0,
            "z_score": 0.0,
            "p_value": 1.0,
            "verdict": "Muestra insuficiente",
        }
    n1 = sum(binary_seq)
    n0 = n - n1
    if n1 == 0 or n0 == 0:
        return {
            "sample_size": n,
            "runs": 1,
            "expected_runs": 1.0,
            "z_score": 0.0,
            "p_value": 1.0,
            "verdict": "Sin alternancia",
        }
    runs = 1
    for i in range(1, n):
        if binary_seq[i] != binary_seq[i - 1]:
            runs += 1
    expected = (2.0 * n1 * n0) / n + 1.0
    denom = (n * n) * (n - 1)
    variance = (2.0 * n1 * n0 * (2.0 * n1 * n0 - n)) / denom if denom > 0 else 0.0
    std = math.sqrt(max(1e-12, variance))
    z = (runs - expected) / std
    p_val = normal_two_tailed_p(z)
    verdict = "Independiente (Aleatoria)" if p_val >= 0.05 else "Patrón de rachas atípico (p < 0.05)"
    return {
        "sample_size": n,
        "runs": runs,
        "expected_runs": round(expected, 2),
        "z_score": round(z, 3),
        "p_value": round(p_val, 4),
        "verdict": verdict,
    }


def compute_session_analytics(spins: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Compute deep statistical analytics for an ordered list of spin dicts (oldest -> newest)."""
    n = len(spins)
    counts = [0] * 38
    pockets_seq: List[str] = []
    idx_seq: List[int] = []

    color_counts = {"red": 0, "black": 0, "green": 0}
    parity_counts = {"even": 0, "odd": 0, "zero": 0}
    half_counts = {"low": 0, "high": 0, "zero": 0}
    dozen_counts = {"1st12": 0, "2nd12": 0, "3rd12": 0, "zero": 0}
    col_counts = {"col1": 0, "col2": 0, "col3": 0, "zero": 0}

    total_wagered = 0.0
    total_return = 0.0

    for s in spins:
        p = str(s["pocket"])
        idx = POCKET_TO_INDEX[p]
        counts[idx] += 1
        pockets_seq.append(p)
        idx_seq.append(idx)

        total_wagered += float(s.get("total_wagered", 0.0))
        total_return += float(s.get("total_return", 0.0))

        c = get_pocket_color(p)
        color_counts[c] += 1

        if p in GREEN_NUMBERS:
            parity_counts["zero"] += 1
            half_counts["zero"] += 1
            dozen_counts["zero"] += 1
            col_counts["zero"] += 1
        else:
            parity_counts["even" if p in EVEN_NUMBERS else "odd"] += 1
            half_counts["low" if p in LOW_NUMBERS else "high"] += 1
            if p in DOZEN_1:
                dozen_counts["1st12"] += 1
            elif p in DOZEN_2:
                dozen_counts["2nd12"] += 1
            else:
                dozen_counts["3rd12"] += 1
            if p in COL_1:
                col_counts["col1"] += 1
            elif p in COL_2:
                col_counts["col2"] += 1
            else:
                col_counts["col3"] += 1

    expected = n / 38.0 if n > 0 else 0.0
    p_theory = 1.0 / 38.0
    std_bin = math.sqrt(n * p_theory * (1.0 - p_theory)) if n > 0 else 0.0

    chi2_stat = 0.0
    entropy = 0.0
    pocket_stats: List[Dict[str, Any]] = []

    for i, pocket in enumerate(AMERICAN_WHEEL):
        cnt = counts[i]
        pct = (cnt / n * 100.0) if n > 0 else 0.0
        z_score = ((cnt - expected) / std_bin) if std_bin > 0 else 0.0
        if expected > 0:
            chi2_stat += ((cnt - expected) ** 2) / expected
        if cnt > 0 and n > 0:
            prob = cnt / n
            entropy -= prob * math.log2(prob)

        pocket_stats.append(
            {
                "pocket": pocket,
                "wheel_index": i,
                "color": get_pocket_color(pocket),
                "count": cnt,
                "frequency_pct": round(pct, 3),
                "expected_count": round(expected, 2),
                "z_score": round(z_score, 3),
            }
        )

    max_entropy = math.log2(38.0)
    p_val = chi2_p_value(chi2_stat, df=37) if n > 0 else 1.0

    if n < 38:
        chi2_verdict = "Muestra pequeña (se recomiendan ≥ 190 giros para χ²)"
    elif p_val < 0.01:
        chi2_verdict = "Sesgo altamente significativo detectado (p < 0.01)"
    elif p_val < 0.05:
        chi2_verdict = "Desviación estadísticamente sospechosa (p < 0.05)"
    else:
        chi2_verdict = "Distribución consistente con rueda justa (p ≥ 0.05)"

    # Hot & cold rankings
    sorted_by_count = sorted(pocket_stats, key=lambda x: (-x["count"], x["wheel_index"]))
    hot_numbers = sorted_by_count[:6]
    cold_numbers = list(reversed(sorted_by_count[-6:]))

    # Streaks computation
    max_streaks = {"red": 0, "black": 0, "green": 0, "even": 0, "odd": 0, "no_zero": 0}
    cur_color = ""
    cur_color_len = 0
    cur_parity = ""
    cur_parity_len = 0
    cur_no_zero = 0

    red_black_binary: List[int] = []
    even_odd_binary: List[int] = []

    for p in pockets_seq:
        c = get_pocket_color(p)
        if c == cur_color:
            cur_color_len += 1
        else:
            cur_color = c
            cur_color_len = 1
        if cur_color_len > max_streaks[c]:
            max_streaks[c] = cur_color_len

        if c == "green":
            cur_no_zero = 0
            cur_parity = ""
            cur_parity_len = 0
        else:
            cur_no_zero += 1
            if cur_no_zero > max_streaks["no_zero"]:
                max_streaks["no_zero"] = cur_no_zero
            red_black_binary.append(1 if c == "red" else 0)
            par = "even" if p in EVEN_NUMBERS else "odd"
            even_odd_binary.append(1 if par == "even" else 0)
            if par == cur_parity:
                cur_parity_len += 1
            else:
                cur_parity = par
                cur_parity_len = 1
            if cur_parity_len > max_streaks[par]:
                max_streaks[par] = cur_parity_len

    # Physical 8-sector (octant) distribution matching the 8 diamond deflectors
    octants: List[Dict[str, Any]] = []
    for k in range(8):
        start = int(round(k * 38 / 8))
        end = int(round((k + 1) * 38 / 8))
        pockets_slice = AMERICAN_WHEEL[start:end]
        sec_count = sum(counts[i] for i in range(start, end))
        sec_expected = (n * len(pockets_slice) / 38.0) if n > 0 else 0.0
        octants.append(
            {
                "sector": f"S{k + 1}",
                "pockets": pockets_slice,
                "count": sec_count,
                "expected": round(sec_expected, 2),
                "pct": round((sec_count / n * 100.0) if n > 0 else 0.0, 2),
                "theoretical_pct": round(len(pockets_slice) / 38.0 * 100.0, 2),
            }
        )

    # Consecutive pocket distance histogram (dealer signature / clustering indicator)
    # Distance signed in [-18, +19] pockets along the physical wheel
    distance_bins = [0] * 19  # 0 to 18..19 absolute pocket separation
    for i in range(1, len(idx_seq)):
        diff = abs(idx_seq[i] - idx_seq[i - 1])
        circ_dist = min(diff, 38 - diff)  # 0..19
        bin_idx = min(18, circ_dist)
        distance_bins[bin_idx] += 1

    empirical_rtp = (total_return / total_wagered * 100.0) if total_wagered > 0 else 0.0

    return {
        "total_spins": n,
        "chi_squared": round(chi2_stat, 3),
        "degrees_of_freedom": 37,
        "p_value": round(p_val, 5),
        "chi2_verdict": chi2_verdict,
        "shannon_entropy": round(entropy, 4),
        "max_entropy": round(max_entropy, 4),
        "entropy_ratio_pct": round((entropy / max_entropy * 100.0) if n > 0 else 0.0, 2),
        "runs_red_black": wald_wolfowitz_runs_test(red_black_binary),
        "runs_even_odd": wald_wolfowitz_runs_test(even_odd_binary),
        "max_streaks": max_streaks,
        "colors": color_counts,
        "parity": parity_counts,
        "halves": half_counts,
        "dozens": dozen_counts,
        "columns": col_counts,
        "pockets": pocket_stats,
        "hot_numbers": hot_numbers,
        "cold_numbers": cold_numbers,
        "octants": octants,
        "distance_bins": distance_bins,
        "financial": {
            "total_wagered": round(total_wagered, 2),
            "total_return": round(total_return, 2),
            "net_profit": round(total_return - total_wagered, 2),
            "empirical_rtp_pct": round(empirical_rtp, 2),
            "theoretical_rtp_pct": 94.74,
            "theoretical_house_edge_pct": 5.26,
        },
    }


def run_monte_carlo(params: Dict[str, Any], active_config: Dict[str, Any]) -> Dict[str, Any]:
    """Run a high-speed Monte Carlo simulation in Python (1,000 to 250,000 spins)."""
    t0 = time.perf_counter()
    num_spins = max(500, min(250_000, int(params.get("num_spins", 25_000))))
    engine = str(params.get("engine", active_config.get("engine", "csprng")))
    seed = int(params.get("seed", active_config.get("seed", 20260417)))
    bet_profile = str(params.get("bet_profile", "red"))  # red | dozen1 | straight_17 | basket
    unit_bet = max(1.0, min(5000.0, float(params.get("unit_bet", 10.0))))
    use_active_bias = bool(params.get("use_active_bias", False))
    surrender_rule = bool(params.get("surrender_rule", active_config.get("surrender_rule", False)))

    bias_map = active_config.get("bias_map") if use_active_bias else {}
    physics = active_config.get("physics") if use_active_bias else None

    indices = fast_batch_draw(
        num_spins=num_spins,
        engine=engine,
        seed=seed,
        bias_map=bias_map,
        physics=physics,
    )

    counts = [0] * 38
    # Precompute winning index set and payout multiplier for the benchmark bet
    if bet_profile == "straight_17":
        win_indices = {POCKET_TO_INDEX["17"]}
        payout_mult = 36.0
        is_even_money = False
        theoretical_rtp = (1.0 / 38.0) * 36.0 * 100.0
    elif bet_profile == "dozen1":
        win_indices = {POCKET_TO_INDEX[p] for p in DOZEN_1}
        payout_mult = 3.0
        is_even_money = False
        theoretical_rtp = (12.0 / 38.0) * 3.0 * 100.0
    elif bet_profile == "basket":
        win_indices = {POCKET_TO_INDEX[p] for p in BASKET_NUMBERS}
        payout_mult = 7.0
        is_even_money = False
        theoretical_rtp = (5.0 / 38.0) * 7.0 * 100.0  # 92.11% (7.89% house edge)
    else:
        win_indices = {POCKET_TO_INDEX[p] for p in RED_NUMBERS}
        payout_mult = 2.0
        is_even_money = True
        theoretical_rtp = (
            ((18.0 * 2.0 + 2.0 * 0.5) / 38.0 * 100.0) if surrender_rule else (18.0 / 38.0 * 2.0 * 100.0)
        )

    zero_indices = {POCKET_TO_INDEX["0"], POCKET_TO_INDEX["00"]}

    sample_points = 80
    step_interval = max(1, num_spins // sample_points)
    convergence_curve: List[Dict[str, Any]] = []

    cum_wagered = 0.0
    cum_return = 0.0
    wins = 0

    for i, idx in enumerate(indices, start=1):
        counts[idx] += 1
        cum_wagered += unit_bet
        if idx in win_indices:
            cum_return += unit_bet * payout_mult
            wins += 1
        elif surrender_rule and is_even_money and idx in zero_indices:
            cum_return += unit_bet * 0.5

        if i % step_interval == 0 or i == num_spins:
            convergence_curve.append(
                {
                    "spin": i,
                    "empirical_rtp": round(cum_return / cum_wagered * 100.0, 3),
                    "net_profit": round(cum_return - cum_wagered, 2),
                }
            )

    expected = num_spins / 38.0
    std_bin = math.sqrt(num_spins * (1.0 / 38.0) * (37.0 / 38.0))
    chi2_stat = sum(((c - expected) ** 2) / expected for c in counts)
    p_val = chi2_p_value(chi2_stat, df=37)

    distribution = [
        {
            "pocket": AMERICAN_WHEEL[i],
            "wheel_index": i,
            "color": get_pocket_color(AMERICAN_WHEEL[i]),
            "count": counts[i],
            "frequency_pct": round(counts[i] / num_spins * 100.0, 3),
            "z_score": round((counts[i] - expected) / std_bin, 2) if std_bin > 0 else 0.0,
        }
        for i in range(38)
    ]

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    empirical_rtp = cum_return / cum_wagered * 100.0
    max_dev = max(distribution, key=lambda x: abs(x["z_score"]))

    return {
        "num_spins": num_spins,
        "engine": engine,
        "seed": seed,
        "bet_profile": bet_profile,
        "unit_bet": unit_bet,
        "use_active_bias": use_active_bias,
        "surrender_rule": surrender_rule,
        "elapsed_ms": elapsed_ms,
        "empirical_rtp_pct": round(empirical_rtp, 3),
        "theoretical_rtp_pct": round(theoretical_rtp, 3),
        "empirical_house_edge_pct": round(100.0 - empirical_rtp, 3),
        "theoretical_house_edge_pct": round(100.0 - theoretical_rtp, 3),
        "win_rate_pct": round(wins / num_spins * 100.0, 3),
        "total_wagered": round(cum_wagered, 2),
        "total_return": round(cum_return, 2),
        "net_profit": round(cum_return - cum_wagered, 2),
        "chi_squared": round(chi2_stat, 3),
        "p_value": round(p_val, 5),
        "most_deviant_pocket": max_dev,
        "convergence_curve": convergence_curve,
        "distribution": distribution,
    }


STRATEGY_LABELS: Dict[str, str] = {
    "flat": "Apuesta Plana (Control)",
    "martingale": "Martingala Clásica",
    "paroli": "Martingala Inversa (Paroli)",
    "fibonacci": "Progresión Fibonacci",
    "dalembert": "Sistema D'Alembert",
    "labouchere": "Cancelación Labouchère",
    "james_bond": "Sistema James Bond",
}


def _simulate_single_strategy_session(
    strategy: str,
    indices: List[int],
    initial_bankroll: float,
    base_bet: float,
    table_min: float,
    table_max: float,
    stop_win: float,
    surrender_rule: bool,
    record_curve: bool = False,
) -> Dict[str, Any]:
    red_idx = {POCKET_TO_INDEX[p] for p in RED_NUMBERS}
    zero_idx = {POCKET_TO_INDEX["0"], POCKET_TO_INDEX["00"]}
    high_idx = {POCKET_TO_INDEX[p] for p in HIGH_NUMBERS}
    sixline_13_18 = {POCKET_TO_INDEX[str(n)] for n in range(13, 19)}

    bankroll = initial_bankroll
    peak = initial_bankroll
    max_drawdown = 0.0
    total_wagered = 0.0
    spins_played = 0
    ruined = False
    hit_target = False

    # Strategy internal state
    cur_bet = base_bet
    paroli_streak = 0
    fib_seq = [1, 1]
    fib_pos = 0
    dalembert_units = 1
    lab_list = [1, 2, 3, 2, 1]

    curve: List[float] = [round(bankroll, 2)] if record_curve else []
    sample_stride = max(1, len(indices) // 60)

    for step, idx in enumerate(indices, start=1):
        if bankroll < table_min:
            ruined = True
            break
        if stop_win > 0 and bankroll >= initial_bankroll + stop_win:
            hit_target = True
            break

        if strategy == "james_bond":
            # Scaled 20-unit spread: 14 units High (19-36), 5 units Six-line (13-18), 1 unit Zero
            unit = max(table_min / 20.0, base_bet / 20.0)
            wager = min(bankroll, table_max, round(unit * 20.0, 2))
            if wager < table_min:
                ruined = True
                break
            u_high = wager * 0.70
            u_six = wager * 0.25
            u_zero = wager * 0.05
            total_wagered += wager
            ret = 0.0
            if idx in high_idx:
                ret += u_high * 2.0
            elif surrender_rule and idx in zero_idx:
                ret += u_high * 0.5
            if idx in sixline_13_18:
                ret += u_six * 6.0
            if idx == POCKET_TO_INDEX["0"]:
                ret += u_zero * 36.0
            bankroll += ret - wager
        else:
            if strategy == "flat":
                desired = base_bet
            elif strategy == "martingale":
                desired = cur_bet
            elif strategy == "paroli":
                desired = cur_bet
            elif strategy == "fibonacci":
                while len(fib_seq) <= fib_pos:
                    fib_seq.append(fib_seq[-1] + fib_seq[-2])
                desired = base_bet * fib_seq[fib_pos]
            elif strategy == "dalembert":
                desired = base_bet * dalembert_units
            elif strategy == "labouchere":
                if not lab_list:
                    lab_list = [1, 2, 3, 2, 1]
                units = lab_list[0] if len(lab_list) == 1 else (lab_list[0] + lab_list[-1])
                desired = base_bet * units
            else:
                desired = base_bet

            wager = min(bankroll, table_max, max(table_min, desired))
            if wager < table_min or wager <= 0:
                ruined = True
                break

            total_wagered += wager
            won = idx in red_idx
            surrendered = (not won) and surrender_rule and (idx in zero_idx)

            if won:
                bankroll += wager
            elif surrendered:
                bankroll -= wager * 0.5
            else:
                bankroll -= wager

            # Update progression state
            if strategy == "martingale":
                cur_bet = base_bet if won else min(table_max, wager * 2.0)
            elif strategy == "paroli":
                if won:
                    paroli_streak += 1
                    if paroli_streak >= 3:
                        paroli_streak = 0
                        cur_bet = base_bet
                    else:
                        cur_bet = min(table_max, wager * 2.0)
                else:
                    paroli_streak = 0
                    cur_bet = base_bet
            elif strategy == "fibonacci":
                if won:
                    fib_pos = max(0, fib_pos - 2)
                else:
                    fib_pos = min(30, fib_pos + 1)
            elif strategy == "dalembert":
                if won:
                    dalembert_units = max(1, dalembert_units - 1)
                else:
                    dalembert_units += 1
            elif strategy == "labouchere":
                if won:
                    if len(lab_list) <= 2:
                        lab_list = [1, 2, 3, 2, 1]
                    else:
                        lab_list = lab_list[1:-1]
                else:
                    lost_units = max(1, int(round(wager / max(1.0, base_bet))))
                    lab_list.append(lost_units)
                    if len(lab_list) > 40:
                        lab_list = [1, 2, 3, 2, 1]

        spins_played = step
        if bankroll > peak:
            peak = bankroll
        dd = (peak - bankroll) / peak * 100.0 if peak > 0 else 0.0
        if dd > max_drawdown:
            max_drawdown = dd

        if record_curve and (step % sample_stride == 0 or step == len(indices)):
            curve.append(round(bankroll, 2))

    if bankroll < table_min:
        ruined = True
    if record_curve and (not curve or curve[-1] != round(bankroll, 2)):
        curve.append(round(bankroll, 2))

    return {
        "final_bankroll": round(bankroll, 2),
        "net_profit": round(bankroll - initial_bankroll, 2),
        "total_wagered": round(total_wagered, 2),
        "max_drawdown_pct": round(max_drawdown, 2),
        "spins_played": spins_played,
        "ruined": ruined,
        "hit_target": hit_target,
        "curve": curve,
    }


def run_strategy_backtest(params: Dict[str, Any], active_config: Dict[str, Any]) -> Dict[str, Any]:
    """Run comparative multi-session backtesting across selected roulette strategies in Python."""
    t0 = time.perf_counter()
    strategies = params.get("strategies") or ["flat", "martingale", "paroli", "fibonacci", "dalembert", "labouchere", "james_bond"]
    valid_strategies = [s for s in strategies if s in STRATEGY_LABELS]
    if not valid_strategies:
        valid_strategies = ["martingale", "fibonacci", "flat"]

    initial_bankroll = max(50.0, min(1_000_000.0, float(params.get("initial_bankroll", 1000.0))))
    base_bet = max(1.0, min(initial_bankroll / 2.0, float(params.get("base_bet", 10.0))))
    spins_per_session = max(20, min(3000, int(params.get("spins_per_session", 250))))
    num_sessions = max(1, min(120, int(params.get("num_sessions", 40))))
    stop_win = max(0.0, min(1_000_000.0, float(params.get("stop_win", 500.0))))
    table_min = max(1.0, float(params.get("table_min", active_config.get("table_min", 1.0))))
    table_max = max(base_bet, float(params.get("table_max", active_config.get("table_max", 2000.0))))
    engine = str(params.get("engine", active_config.get("engine", "csprng")))
    seed = int(params.get("seed", active_config.get("seed", 20260417)))
    surrender_rule = bool(params.get("surrender_rule", active_config.get("surrender_rule", False)))
    use_active_bias = bool(params.get("use_active_bias", False))

    bias_map = active_config.get("bias_map") if use_active_bias else {}
    physics = active_config.get("physics") if use_active_bias else None

    # Generate identical spin sequences for all strategies so comparison is apples-to-apples!
    total_draws = num_sessions * spins_per_session
    all_indices = fast_batch_draw(
        num_spins=total_draws,
        engine=engine,
        seed=seed,
        bias_map=bias_map,
        physics=physics,
    )
    session_chunks = [
        all_indices[i * spins_per_session : (i + 1) * spins_per_session]
        for i in range(num_sessions)
    ]

    results: List[Dict[str, Any]] = []
    for strat in valid_strategies:
        finals: List[float] = []
        drawdowns: List[float] = []
        wagered_list: List[float] = []
        spins_list: List[int] = []
        ruins = 0
        targets = 0
        profitable = 0
        sample_curves: List[List[float]] = []

        for s_idx, chunk in enumerate(session_chunks):
            record = s_idx < 5
            res = _simulate_single_strategy_session(
                strategy=strat,
                indices=chunk,
                initial_bankroll=initial_bankroll,
                base_bet=base_bet,
                table_min=table_min,
                table_max=table_max,
                stop_win=stop_win,
                surrender_rule=surrender_rule,
                record_curve=record,
            )
            finals.append(res["final_bankroll"])
            drawdowns.append(res["max_drawdown_pct"])
            wagered_list.append(res["total_wagered"])
            spins_list.append(res["spins_played"])
            if res["ruined"]:
                ruins += 1
            if res["hit_target"]:
                targets += 1
            if res["final_bankroll"] > initial_bankroll:
                profitable += 1
            if record:
                sample_curves.append(res["curve"])

        avg_final = statistics.mean(finals)
        med_final = statistics.median(finals)
        total_w = sum(wagered_list)
        total_net = sum(f - initial_bankroll for f in finals)
        roi_on_wagered = (total_net / total_w * 100.0) if total_w > 0 else 0.0

        results.append(
            {
                "strategy": strat,
                "label": STRATEGY_LABELS[strat],
                "avg_final_bankroll": round(avg_final, 2),
                "median_final_bankroll": round(med_final, 2),
                "best_bankroll": round(max(finals), 2),
                "worst_bankroll": round(min(finals), 2),
                "avg_net_profit": round(avg_final - initial_bankroll, 2),
                "roi_on_wagered_pct": round(roi_on_wagered, 2),
                "ruin_rate_pct": round(ruins / num_sessions * 100.0, 1),
                "target_hit_rate_pct": round(targets / num_sessions * 100.0, 1),
                "profitable_sessions_pct": round(profitable / num_sessions * 100.0, 1),
                "avg_max_drawdown_pct": round(statistics.mean(drawdowns), 1),
                "avg_spins_survived": round(statistics.mean(spins_list), 1),
                "sample_curves": sample_curves,
            }
        )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    return {
        "initial_bankroll": initial_bankroll,
        "base_bet": base_bet,
        "spins_per_session": spins_per_session,
        "num_sessions": num_sessions,
        "stop_win": stop_win,
        "table_min": table_min,
        "table_max": table_max,
        "engine": engine,
        "surrender_rule": surrender_rule,
        "use_active_bias": use_active_bias,
        "elapsed_ms": elapsed_ms,
        "results": results,
    }
