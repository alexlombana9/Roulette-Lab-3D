import type {
  BacktestResult,
  ExperimentRecord,
  LabStatePayload,
  MonteCarloResult,
  PlacedBet,
  SessionAnalytics,
  SessionInfo,
  SpinRecord,
  SpinResponsePayload,
  TableConfig,
} from '../types/roulette';

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Respuesta inválida del servidor (${res.status})`);
  }
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Error de API (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const rouletteApi = {
  getState: () => apiFetch<LabStatePayload>('/api/state'),

  spin: (bets: PlacedBet[]) =>
    apiFetch<SpinResponsePayload>('/api/spin', {
      method: 'POST',
      body: JSON.stringify({ bets }),
    }),

  quickSpins: (count: number) =>
    apiFetch<{
      added: number;
      session: SessionInfo;
      recent_spins: SpinRecord[];
      analytics: SessionAnalytics;
    }>('/api/quick-spins', {
      method: 'POST',
      body: JSON.stringify({ count }),
    }),

  updateConfig: (patch: Partial<TableConfig> & { reset_defaults?: boolean }) =>
    apiFetch<{ config: TableConfig }>('/api/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  runMonteCarlo: (params: {
    num_spins: number;
    engine: string;
    seed: number;
    bet_profile: string;
    unit_bet: number;
    use_active_bias: boolean;
    surrender_rule: boolean;
  }) =>
    apiFetch<{ result: MonteCarloResult; experiment: ExperimentRecord }>('/api/monte-carlo', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  runBacktest: (params: {
    strategies: string[];
    initial_bankroll: number;
    base_bet: number;
    spins_per_session: number;
    num_sessions: number;
    stop_win: number;
    table_min: number;
    table_max: number;
    engine: string;
    seed: number;
    surrender_rule: boolean;
    use_active_bias: boolean;
  }) =>
    apiFetch<{ result: BacktestResult; experiment: ExperimentRecord }>('/api/backtest', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  listExperiments: () => apiFetch<{ experiments: ExperimentRecord[] }>('/api/experiments'),

  createSession: (name: string, initial_bankroll: number) =>
    apiFetch<{ session: SessionInfo; sessions: SessionInfo[] }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ name, initial_bankroll }),
    }),

  activateSession: (session_id: number) =>
    apiFetch<{
      session: SessionInfo;
      sessions: SessionInfo[];
      recent_spins: SpinRecord[];
      analytics: SessionAnalytics;
    }>('/api/sessions/activate', {
      method: 'POST',
      body: JSON.stringify({ session_id }),
    }),

  resetSession: (session_id: number, bankroll?: number, clear_spins?: boolean) =>
    apiFetch<{
      session: SessionInfo;
      sessions: SessionInfo[];
      recent_spins: SpinRecord[];
      analytics: SessionAnalytics;
    }>('/api/sessions/reset', {
      method: 'POST',
      body: JSON.stringify({ session_id, bankroll, clear_spins }),
    }),

  deleteSession: (session_id: number) =>
    apiFetch<{
      session: SessionInfo;
      sessions: SessionInfo[];
      recent_spins: SpinRecord[];
      analytics: SessionAnalytics;
    }>(`/api/sessions/${session_id}`, {
      method: 'DELETE',
    }),

  downloadExport: async (
    format: 'csv' | 'json',
    scope: 'spins' | 'experiments' | 'all' = 'spins',
    sessionId?: number,
  ) => {
    const qs = new URLSearchParams({ format, scope });
    if (sessionId) qs.set('session_id', String(sessionId));
    const res = await fetch(`/api/export?${qs.toString()}`);
    if (!res.ok) {
      throw new Error('No se pudo generar la exportación de datos.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      format === 'csv'
        ? `roulette_${scope}_${sessionId || 'active'}.csv`
        : `roulette_lab_${scope}_${sessionId || 'active'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
