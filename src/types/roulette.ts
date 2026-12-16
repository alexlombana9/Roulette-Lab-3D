export const AMERICAN_WHEEL: readonly string[] = [
  '0', '28', '9', '26', '30', '11', '7', '20', '32', '17',
  '5', '22', '34', '15', '3', '24', '36', '13', '1',
  '00', '27', '10', '25', '29', '12', '8', '19', '31', '18',
  '6', '21', '33', '16', '4', '23', '35', '14', '2',
] as const;

export const RED_NUMBERS = new Set<string>([
  '1', '3', '5', '7', '9', '12', '14', '16', '18',
  '19', '21', '23', '25', '27', '30', '32', '34', '36',
]);

export function getPocketColor(pocket: string): 'red' | 'black' | 'green' {
  if (pocket === '0' || pocket === '00') return 'green';
  return RED_NUMBERS.has(pocket) ? 'red' : 'black';
}

export type EngineType = 'csprng' | 'prng_mt' | 'prng_lcg' | 'physics';

export type BetType =
  | 'straight'
  | 'split'
  | 'street'
  | 'corner'
  | 'basket'
  | 'sixline'
  | 'dozen'
  | 'column'
  | 'even_money';

export interface PlacedBet {
  id: string;
  label: string;
  type: BetType;
  selection?: string;
  numbers?: string[];
  amount: number;
}

export interface EvaluatedBet extends PlacedBet {
  payout_ratio: string;
  won: boolean;
  surrendered: boolean;
  gross_return: number;
  net_profit: number;
}

export interface PhysicsParams {
  rotor_omega: number;
  ball_omega: number;
  track_friction: number;
  rotor_friction: number;
  drop_omega: number;
  deflector_scatter: number;
  wheel_tilt: number;
  tilt_pocket: number;
}

export interface TableConfig {
  engine: EngineType;
  seed: number;
  prng_step: number;
  table_min: number;
  table_max: number;
  surrender_rule: boolean;
  physics: PhysicsParams;
  bias_map: Record<string, number>;
}

export interface SessionInfo {
  id: number;
  name: string;
  created_at: string;
  initial_bankroll: number;
  current_bankroll: number;
  is_active: number;
  spin_count: number;
}

export interface SpinKinematics {
  engine: string;
  seed?: number | null;
  prng_step?: number | null;
  uniform_sample?: number;
  rotor_start_angle: number;
  rotor_omega: number;
  rotor_friction: number;
  ball_start_angle: number;
  ball_omega: number;
  track_friction: number;
  drop_time: number;
  settle_time: number;
  total_duration: number;
  deflector_index: number;
  bounce_hops: number;
  wheel_tilt: number;
  final_pocket_index: number;
}

export interface SpinRecord {
  id: number;
  session_id: number;
  spin_number: number;
  created_at: string;
  pocket: string;
  wheel_index: number;
  color: 'red' | 'black' | 'green';
  engine: EngineType;
  total_wagered: number;
  total_return: number;
  net_profit: number;
  bets: EvaluatedBet[];
  kinematics: SpinKinematics;
}

export interface PocketStat {
  pocket: string;
  wheel_index: number;
  color: 'red' | 'black' | 'green';
  count: number;
  frequency_pct: number;
  expected_count: number;
  z_score: number;
}

export interface RunsTestResult {
  sample_size: number;
  runs: number;
  expected_runs: number;
  z_score: number;
  p_value: number;
  verdict: string;
}

export interface OctantStat {
  sector: string;
  pockets: string[];
  count: number;
  expected: number;
  pct: number;
  theoretical_pct: number;
}

export interface SessionAnalytics {
  total_spins: number;
  chi_squared: number;
  degrees_of_freedom: number;
  p_value: number;
  chi2_verdict: string;
  shannon_entropy: number;
  max_entropy: number;
  entropy_ratio_pct: number;
  runs_red_black: RunsTestResult;
  runs_even_odd: RunsTestResult;
  max_streaks: {
    red: number;
    black: number;
    green: number;
    even: number;
    odd: number;
    no_zero: number;
  };
  colors: { red: number; black: number; green: number };
  parity: { even: number; odd: number; zero: number };
  halves: { low: number; high: number; zero: number };
  dozens: { '1st12': number; '2nd12': number; '3rd12': number; zero: number };
  columns: { col1: number; col2: number; col3: number; zero: number };
  pockets: PocketStat[];
  hot_numbers: PocketStat[];
  cold_numbers: PocketStat[];
  octants: OctantStat[];
  distance_bins: number[];
  financial: {
    total_wagered: number;
    total_return: number;
    net_profit: number;
    empirical_rtp_pct: number;
    theoretical_rtp_pct: number;
    theoretical_house_edge_pct: number;
  };
}

export interface LabStatePayload {
  wheel_order: string[];
  session: SessionInfo;
  sessions: SessionInfo[];
  config: TableConfig;
  recent_spins: SpinRecord[];
  analytics: SessionAnalytics;
}

export interface SpinResponsePayload {
  spin: SpinRecord;
  payout: {
    total_wagered: number;
    total_return: number;
    net_profit: number;
    bets: EvaluatedBet[];
  };
  session: SessionInfo;
  config: TableConfig;
  recent_spins: SpinRecord[];
  analytics: SessionAnalytics;
}

export interface MonteCarloResult {
  num_spins: number;
  engine: EngineType;
  seed: number;
  bet_profile: string;
  unit_bet: number;
  use_active_bias: boolean;
  surrender_rule: boolean;
  elapsed_ms: number;
  empirical_rtp_pct: number;
  theoretical_rtp_pct: number;
  empirical_house_edge_pct: number;
  theoretical_house_edge_pct: number;
  win_rate_pct: number;
  total_wagered: number;
  total_return: number;
  net_profit: number;
  chi_squared: number;
  p_value: number;
  most_deviant_pocket: {
    pocket: string;
    color: 'red' | 'black' | 'green';
    count: number;
    frequency_pct: number;
    z_score: number;
  };
  convergence_curve: Array<{
    spin: number;
    empirical_rtp: number;
    net_profit: number;
  }>;
  distribution: Array<{
    pocket: string;
    wheel_index: number;
    color: 'red' | 'black' | 'green';
    count: number;
    frequency_pct: number;
    z_score: number;
  }>;
}

export interface StrategyResult {
  strategy: string;
  label: string;
  avg_final_bankroll: number;
  median_final_bankroll: number;
  best_bankroll: number;
  worst_bankroll: number;
  avg_net_profit: number;
  roi_on_wagered_pct: number;
  ruin_rate_pct: number;
  target_hit_rate_pct: number;
  profitable_sessions_pct: number;
  avg_max_drawdown_pct: number;
  avg_spins_survived: number;
  sample_curves: number[][];
}

export interface BacktestResult {
  initial_bankroll: number;
  base_bet: number;
  spins_per_session: number;
  num_sessions: number;
  stop_win: number;
  table_min: number;
  table_max: number;
  engine: EngineType;
  surrender_rule: boolean;
  use_active_bias: boolean;
  elapsed_ms: number;
  results: StrategyResult[];
}

export interface ExperimentRecord {
  id: number;
  kind: 'monte_carlo' | 'backtest';
  title: string;
  created_at: string;
  params: Record<string, unknown>;
  summary: Record<string, unknown>;
}
