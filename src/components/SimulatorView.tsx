import React, { useEffect, useState } from 'react';
import { Download, HelpCircle, Play, RefreshCw } from 'lucide-react';
import { rouletteApi } from '../services/api';
import type {
  BacktestResult,
  EngineType,
  ExperimentRecord,
  MonteCarloResult,
  TableConfig,
} from '../types/roulette';
import { HelpTip } from './HelpTooltip';
import { soundEngine } from '../utils/sound';

interface SimulatorViewProps {
  config: TableConfig;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onOpenHelp: () => void;
}

const ALL_STRATEGIES = [
  { id: 'flat', label: 'Apuesta Plana' },
  { id: 'martingale', label: 'Martingala' },
  { id: 'paroli', label: 'Paroli (Inversa)' },
  { id: 'fibonacci', label: 'Fibonacci' },
  { id: 'dalembert', label: "D'Alembert" },
  { id: 'labouchere', label: 'Labouchère' },
  { id: 'james_bond', label: 'James Bond' },
] as const;

const CURVE_COLORS = ['#C9A24D', '#38BDF8', '#10B981', '#F43F5E', '#A78BFA'];

export const SimulatorView: React.FC<SimulatorViewProps> = ({
  config,
  onNotify,
  onOpenHelp,
}) => {
  const [subTab, setSubTab] = useState<'monte_carlo' | 'backtest'>('monte_carlo');

  // Monte Carlo state
  const [mcSpins, setMcSpins] = useState(50000);
  const [mcEngine, setMcEngine] = useState<EngineType>(config.engine);
  const [mcSeed, setMcSeed] = useState(config.seed);
  const [mcBetProfile, setMcBetProfile] = useState<'red' | 'dozen1' | 'straight_17' | 'basket'>('red');
  const [mcUnitBet, setMcUnitBet] = useState(10);
  const [mcUseBias, setMcUseBias] = useState(false);
  const [mcSurrender, setMcSurrender] = useState(config.surrender_rule);
  const [mcLoading, setMcLoading] = useState(false);
  const [mcResult, setMcResult] = useState<MonteCarloResult | null>(null);

  // Backtest state
  const [selectedStrategies, setSelectedStrategies] = useState<string[]>([
    'flat',
    'martingale',
    'paroli',
    'fibonacci',
    'dalembert',
    'labouchere',
    'james_bond',
  ]);
  const [btBankroll, setBtBankroll] = useState(1000);
  const [btBaseBet, setBtBaseBet] = useState(10);
  const [btSpins, setBtSpins] = useState(250);
  const [btSessions, setBtSessions] = useState(40);
  const [btStopWin, setBtStopWin] = useState(500);
  const [btTableMax, setBtTableMax] = useState(2000);
  const [btUseBias, setBtUseBias] = useState(false);
  const [btLoading, setBtLoading] = useState(false);
  const [btResult, setBtResult] = useState<BacktestResult | null>(null);
  const [inspectedStrategy, setInspectedStrategy] = useState<string>('martingale');

  // Saved Experiments from SQLite
  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);

  const loadExperiments = async () => {
    try {
      const res = await rouletteApi.listExperiments();
      setExperiments(res.experiments);
    } catch {
      // ignore initial quiet failure
    }
  };

  useEffect(() => {
    loadExperiments();
  }, []);

  const handleRunMonteCarlo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMcLoading(true);
    try {
      const res = await rouletteApi.runMonteCarlo({
        num_spins: mcSpins,
        engine: mcEngine,
        seed: mcSeed,
        bet_profile: mcBetProfile,
        unit_bet: mcUnitBet,
        use_active_bias: mcUseBias,
        surrender_rule: mcSurrender,
      });
      setMcResult(res.result);
      await loadExperiments();
      onNotify(`Monte Carlo completado (${res.result.num_spins.toLocaleString()} giros en ${res.result.elapsed_ms} ms)`);
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setMcLoading(false);
    }
  };

  const handleRunBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStrategies.length === 0) {
      onNotify('Selecciona al menos una estrategia.', 'err');
      return;
    }
    setBtLoading(true);
    try {
      const res = await rouletteApi.runBacktest({
        strategies: selectedStrategies,
        initial_bankroll: btBankroll,
        base_bet: btBaseBet,
        spins_per_session: btSpins,
        num_sessions: btSessions,
        stop_win: btStopWin,
        table_min: config.table_min,
        table_max: btTableMax,
        engine: config.engine,
        seed: config.seed,
        surrender_rule: config.surrender_rule,
        use_active_bias: btUseBias,
      });
      setBtResult(res.result);
      if (res.result.results.length > 0) {
        setInspectedStrategy(res.result.results[0].strategy);
      }
      await loadExperiments();
      onNotify(`Backtest finalizado en Python (${res.result.elapsed_ms} ms)`);
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setBtLoading(false);
    }
  };

  const toggleStrategy = (id: string) => {
    setSelectedStrategies((prev) => {
      const exists = prev.includes(id);
      soundEngine.playToggle(!exists);
      return exists ? prev.filter((x) => x !== id) : [...prev, id];
    });
  };

  // Build SVG polyline coordinates for Monte Carlo RTP convergence
  const renderConvergenceChart = (res: MonteCarloResult) => {
    const pts = res.convergence_curve;
    if (pts.length < 2) return null;
    const minY = Math.min(res.theoretical_rtp_pct - 12, ...pts.map((p) => p.empirical_rtp));
    const maxY = Math.max(res.theoretical_rtp_pct + 12, ...pts.map((p) => p.empirical_rtp));
    const rangeY = Math.max(5, maxY - minY);
    const W = 720;
    const H = 210;
    const padL = 46;
    const padR = 16;
    const padT = 16;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const toX = (idx: number) => padL + (idx / (pts.length - 1)) * plotW;
    const toY = (val: number) => padT + ((maxY - val) / rangeY) * plotH;

    const polyPoints = pts.map((p, i) => `${toX(i).toFixed(1)},${toY(p.empirical_rtp).toFixed(1)}`).join(' ');
    const theoryY = toY(res.theoretical_rtp_pct);

    return (
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[460px] h-[200px] sm:h-[220px]">
        {/* Y Grid */}
        {[minY, (minY + maxY) / 2, maxY].map((tick, idx) => {
          const y = toY(tick);
          return (
            <g key={idx}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="rgba(255,255,255,0.06)" />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                fill="#94A3B8"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {tick.toFixed(1)}%
              </text>
            </g>
          );
        })}

        {/* Theoretical RTP Dashed Reference Line */}
        <line
          x1={padL}
          x2={W - padR}
          y1={theoryY}
          y2={theoryY}
          stroke="#C9A24D"
          strokeDasharray="5 4"
          strokeWidth="1.4"
        />
        <text
          x={W - padR - 4}
          y={theoryY - 5}
          textAnchor="end"
          fill="#DFC07A"
          fontSize="9.5"
          fontFamily="JetBrains Mono, monospace"
        >
          RTP Teórico {res.theoretical_rtp_pct.toFixed(2)}%
        </text>

        {/* Empirical Convergence Polyline */}
        <polyline
          fill="none"
          stroke="#38BDF8"
          strokeWidth="2"
          strokeLinejoin="round"
          points={polyPoints}
        />

        {/* X Axis labels */}
        <text x={padL} y={H - 8} fill="#64748B" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
          Giro 1
        </text>
        <text
          x={W - padR}
          y={H - 8}
          textAnchor="end"
          fill="#64748B"
          fontSize="9.5"
          fontFamily="JetBrains Mono, monospace"
        >
          Giro {res.num_spins.toLocaleString()}
        </text>
      </svg>
      </div>
    );
  };

  // Render Backtest sample bankroll curves for inspected strategy
  const renderBacktestCurves = (res: BacktestResult) => {
    const active = res.results.find((r) => r.strategy === inspectedStrategy) || res.results[0];
    if (!active || active.sample_curves.length === 0) return null;

    const allVals = active.sample_curves.flat();
    const minY = Math.min(0, ...allVals);
    const maxY = Math.max(res.initial_bankroll * 1.35, ...allVals);
    const rangeY = Math.max(100, maxY - minY);
    const W = 720;
    const H = 210;
    const padL = 56;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const toY = (v: number) => padT + ((maxY - v) / rangeY) * plotH;
    const baseLineY = toY(res.initial_bankroll);

    return (
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[460px] h-[200px] sm:h-[220px]">
        {[minY, res.initial_bankroll, maxY].map((val, i) => {
          const y = toY(val);
          return (
            <g key={i}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="rgba(255,255,255,0.06)" />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                fill="#94A3B8"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                ${Math.round(val).toLocaleString()}
              </text>
            </g>
          );
        })}

        <line
          x1={padL}
          x2={W - padR}
          y1={baseLineY}
          y2={baseLineY}
          stroke="#C9A24D"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />

        {active.sample_curves.map((curve, idx) => {
          const pts = curve
            .map((v, i) => {
              const x = padL + (i / Math.max(1, curve.length - 1)) * plotW;
              return `${x.toFixed(1)},${toY(v).toFixed(1)}`;
            })
            .join(' ');
          return (
            <polyline
              key={idx}
              fill="none"
              stroke={CURVE_COLORS[idx % CURVE_COLORS.length]}
              strokeWidth="1.75"
              strokeOpacity="0.88"
              points={pts}
            />
          );
        })}

        <text x={padL} y={H - 6} fill="#64748B" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
          Inicio (${res.initial_bankroll.toLocaleString()})
        </text>
        <text
          x={W - padR}
          y={H - 6}
          textAnchor="end"
          fill="#64748B"
          fontSize="9.5"
          fontFamily="JetBrains Mono, monospace"
        >
          Hasta {res.spins_per_session} giros · 5 sesiones muestrales
        </text>
      </svg>
      </div>
    );
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5 sm:space-y-6">
      {/* Header & Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-4 sm:pb-5">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold text-[#F5EFE2] tracking-wide">
            Simulador Monte Carlo y Backtester de Estrategias
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-400">
            Cálculo masivo en Python 3.11 · Convergencia de esperanza matemática y auditoría de sistemas de progresión
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onOpenHelp}
            className="min-h-[42px] sm:min-h-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141A21] border border-white/12 text-xs font-medium text-[#DFC07A] hover:border-[#C9A24D]/60 transition-colors whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Ayuda
          </button>
          <div className="flex flex-1 sm:flex-initial items-center gap-1 p-1 rounded-lg bg-[#141A21] border border-white/10">
            <button
              type="button"
              onClick={() => {
                if (subTab !== 'monte_carlo') soundEngine.playTabSwitch();
                setSubTab('monte_carlo');
              }}
              className={`min-h-[38px] sm:min-h-0 flex-1 sm:flex-initial px-3 sm:px-4 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'monte_carlo'
                  ? 'bg-[#C9A24D] text-[#0B0F13]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Monte Carlo
            </button>
            <button
              type="button"
              onClick={() => {
                if (subTab !== 'backtest') soundEngine.playTabSwitch();
                setSubTab('backtest');
              }}
              className={`min-h-[38px] sm:min-h-0 flex-1 sm:flex-initial px-3 sm:px-4 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'backtest'
                  ? 'bg-[#C9A24D] text-[#0B0F13]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Estrategias
            </button>
          </div>
        </div>
      </div>

      {/* MONTE CARLO TAB */}
      {subTab === 'monte_carlo' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Parameters Column */}
          <form
            onSubmit={handleRunMonteCarlo}
            className="lg:col-span-4 rounded-xl bg-[#141A21] border border-white/8 p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-white">
              Parámetros del Experimento
              <HelpTip
                title="Simulación Monte Carlo"
                body="Ejecuta miles de giros independientes en Python para visualizar la Ley de los Grandes Números y comprobar cuánto se aproxima el retorno real (RTP) al teórico."
                tip="Prueba la apuesta Cesta (7.89% ventaja) frente a Rojo con Surrender (2.63%)."
              />
            </h2>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                Número de giros (1,000 – 250,000)
              </label>
              <input
                type="number"
                min={500}
                max={250000}
                step={500}
                value={mcSpins}
                onChange={(e) => setMcSpins(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0B0F13] border border-white/12 px-3 py-2 font-mono tabular-nums text-sm text-white focus:outline-none focus:border-[#C9A24D]"
              />
              <div className="mt-1.5 flex gap-1.5">
                {[5000, 25000, 100000, 250000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setMcSpins(v)}
                    className="min-h-[36px] sm:min-h-0 flex-1 py-1 rounded bg-[#0E1319] border border-white/8 font-mono tabular-nums text-[11px] text-slate-300 hover:border-[#C9A24D]/50"
                  >
                    {v >= 1000 ? `${v / 1000}k` : v}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Motor Python</label>
                <select
                  value={mcEngine}
                  onChange={(e) => setMcEngine(e.target.value as EngineType)}
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-2 text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                >
                  <option value="csprng">CSPRNG (secrets)</option>
                  <option value="prng_mt">Mersenne Twister</option>
                  <option value="prng_lcg">LCG Clásico 32-bit</option>
                  <option value="physics">Motor Físico</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Semilla PRNG</label>
                <input
                  type="number"
                  value={mcSeed}
                  onChange={(e) => setMcSeed(Number(e.target.value))}
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-2 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Apuesta de Referencia</label>
                <select
                  value={mcBetProfile}
                  onChange={(e) => setMcBetProfile(e.target.value as typeof mcBetProfile)}
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-2 text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                >
                  <option value="red">Rojo 1:1 (5.26% edge)</option>
                  <option value="dozen1">1ª Docena 2:1 (5.26% edge)</option>
                  <option value="straight_17">Pleno 17 — 35:1 (5.26% edge)</option>
                  <option value="basket">Cesta 0-00-1-2-3 — 6:1 (7.89%)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Unidad ($)</label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={mcUnitBet}
                  onChange={(e) => setMcUnitBet(Number(e.target.value))}
                  className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-2 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mcUseBias}
                  onChange={(e) => setMcUseBias(e.target.checked)}
                  className="mt-0.5 accent-[#C9A24D]"
                />
                Aplicar sesgo mecánico / inclinación configurada en Admin
              </label>
              <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mcSurrender}
                  onChange={(e) => setMcSurrender(e.target.checked)}
                  className="mt-0.5 accent-[#C9A24D]"
                />
                Activar regla Surrender de Atlantic City (2.63% en suertes)
              </label>
            </div>

            <button
              type="submit"
              disabled={mcLoading}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold disabled:opacity-50 transition-colors"
            >
              {mcLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {mcLoading ? 'Ejecutando en Python...' : 'Ejecutar Simulación Monte Carlo'}
            </button>
          </form>

          {/* Results Column */}
          <div className="lg:col-span-8 space-y-5">
            {!mcResult ? (
              <div className="rounded-xl bg-[#141A21] border border-white/8 p-10 text-center">
                <p className="text-sm font-medium text-slate-200">
                  Listo para simular hasta 250,000 giros en Python
                </p>
                <p className="mt-1.5 text-xs text-slate-400 max-w-md mx-auto">
                  Configura el motor, el perfil de apuesta o compara la rueda justa contra un sesgo mecánico para observar la convergencia de la Ley de los Grandes Números.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-[#141A21] border border-white/8 p-4">
                    <div className="text-[11px] text-slate-400">RTP Empírico</div>
                    <div className="mt-1 font-mono tabular-nums text-xl font-bold text-white">
                      {mcResult.empirical_rtp_pct.toFixed(2)}%
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                      Teórico {mcResult.theoretical_rtp_pct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#141A21] border border-white/8 p-4">
                    <div className="text-[11px] text-slate-400">Ventaja de la Casa</div>
                    <div className="mt-1 font-mono tabular-nums text-xl font-bold text-amber-400">
                      {mcResult.empirical_house_edge_pct.toFixed(2)}%
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                      Teórica {mcResult.theoretical_house_edge_pct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#141A21] border border-white/8 p-4">
                    <div className="text-[11px] text-slate-400">Chi-cuadrado (38 casillas)</div>
                    <div className="mt-1 font-mono tabular-nums text-xl font-bold text-white">
                      {mcResult.chi_squared.toFixed(2)}
                    </div>
                    <div
                      className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                        mcResult.p_value < 0.05 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      p = {mcResult.p_value.toFixed(4)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#141A21] border border-white/8 p-4">
                    <div className="text-[11px] text-slate-400">Balance Neto</div>
                    <div
                      className={`mt-1 font-mono tabular-nums text-xl font-bold ${
                        mcResult.net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {mcResult.net_profit >= 0 ? '+' : ''}${mcResult.net_profit.toLocaleString()}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                      Python: {mcResult.elapsed_ms} ms
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h3 className="text-sm font-semibold text-white">
                      Curva de Convergencia RTP (Ley de los Grandes Números)
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      Mayor desviación: Casilla {mcResult.most_deviant_pocket.pocket} (Z ={' '}
                      {mcResult.most_deviant_pocket.z_score >= 0 ? '+' : ''}
                      {mcResult.most_deviant_pocket.z_score})
                    </span>
                  </div>
                  {renderConvergenceChart(mcResult)}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* BACKTESTER TAB */}
      {subTab === 'backtest' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleRunBacktest}
            className="lg:col-span-4 rounded-xl bg-[#141A21] border border-white/8 p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-white">
              Configurar Comparativa
              <HelpTip
                title="Backtesting de Estrategias"
                body="Todas las estrategias seleccionadas se ejecutan sobre exactamente las mismas secuencias de giros en Python, aplicando tu capital inicial, tope de mesa y meta de ganancia."
                tip="Haz clic en cualquier fila de resultados para graficar sus 5 trayectorias muestrales."
              />
            </h2>

            <div>
              <div className="text-xs text-slate-400 mb-2">Estrategias a evaluar en paralelo</div>
              <div className="grid grid-cols-2 gap-1.5">
                {ALL_STRATEGIES.map((st) => {
                  const active = selectedStrategies.includes(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => toggleStrategy(st.id)}
                      className={`min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border text-xs font-medium text-left transition-colors ${
                        active
                          ? 'bg-[#C9A24D]/15 border-[#C9A24D] text-[#DFC07A]'
                          : 'bg-[#0B0F13] border-white/10 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Capital inicial ($)</label>
                <input
                  type="number"
                  min={50}
                  max={1000000}
                  value={btBankroll}
                  onChange={(e) => setBtBankroll(Number(e.target.value))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Apuesta base ($)</label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={btBaseBet}
                  onChange={(e) => setBtBaseBet(Number(e.target.value))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Giros / sesión</label>
                <input
                  type="number"
                  min={20}
                  max={3000}
                  value={btSpins}
                  onChange={(e) => setBtSpins(Number(e.target.value))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Sesiones (1–120)</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={btSessions}
                  onChange={(e) => setBtSessions(Number(e.target.value))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Meta ganancia ($)</label>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={btStopWin}
                  onChange={(e) => setBtStopWin(Number(e.target.value))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tope de mesa ($)</label>
                <input
                  type="number"
                  min={10}
                  max={250000}
                  value={btTableMax}
                  onChange={(e) => setBtTableMax(Number(e.target.value))}
                  className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={btUseBias}
                onChange={(e) => setBtUseBias(e.target.checked)}
                className="mt-0.5 accent-[#C9A24D]"
              />
              Usar sesgo mecánico activo de la rueda
            </label>

            <button
              type="submit"
              disabled={btLoading}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold disabled:opacity-50 transition-colors"
            >
              {btLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {btLoading ? 'Evaluando en Python...' : 'Ejecutar Backtest Comparativo'}
            </button>
          </form>

          <div className="lg:col-span-8 space-y-5">
            {!btResult ? (
              <div className="rounded-xl bg-[#141A21] border border-white/8 p-10 text-center">
                <p className="text-sm font-medium text-slate-200">
                  Auditoría comparativa de sistemas de apuesta
                </p>
                <p className="mt-1.5 text-xs text-slate-400 max-w-md mx-auto">
                  Todas las estrategias seleccionadas se ejecutan sobre exactamente las mismas secuencias de giros en Python bajo límites reales de banca y tope de mesa.
                </p>
              </div>
            ) : (
              <>
                {/* Sample Bankroll Curves */}
                <div className="rounded-xl bg-[#141A21] border border-white/8 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-semibold text-white">
                      Trayectorias de Banca (5 Sesiones Muestrales)
                    </h3>
                    <div className="flex flex-wrap gap-1">
                      {btResult.results.map((r) => (
                        <button
                          key={r.strategy}
                          type="button"
                          onClick={() => setInspectedStrategy(r.strategy)}
                          className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors ${
                            inspectedStrategy === r.strategy
                              ? 'bg-[#C9A24D] text-[#0B0F13] font-semibold'
                              : 'bg-[#0B0F13] text-slate-300 hover:text-white'
                          }`}
                        >
                          {r.label.split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                  {renderBacktestCurves(btResult)}
                </div>

                {/* Comparative Table */}
                <div className="rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5 overflow-x-auto">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-semibold text-white">
                      Resultados Comparativos ({btResult.num_sessions} sesiones × {btResult.spins_per_session} giros)
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      Python: {btResult.elapsed_ms} ms
                    </span>
                  </div>
                  <table className="w-full min-w-[620px] text-left border-collapse text-xs">
                    <thead className="text-slate-400 border-b border-white/10">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Estrategia</th>
                        <th className="py-2 px-2 font-medium text-right">Banca Media</th>
                        <th className="py-2 px-2 font-medium text-right">Neto Medio</th>
                        <th className="py-2 px-2 font-medium text-right">ROI Apostado</th>
                        <th className="py-2 px-2 font-medium text-right">Quiebra</th>
                        <th className="py-2 px-2 font-medium text-right">Meta Lograda</th>
                        <th className="py-2 pl-2 font-medium text-right">Drawdown</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/6 font-mono tabular-nums">
                      {btResult.results.map((r) => (
                        <tr
                          key={r.strategy}
                          onClick={() => setInspectedStrategy(r.strategy)}
                          className={`cursor-pointer hover:bg-white/[0.03] ${
                            inspectedStrategy === r.strategy ? 'bg-[#C9A24D]/10' : ''
                          }`}
                        >
                          <td className="py-2.5 pr-3 font-sans font-medium text-slate-100">
                            {r.label}
                          </td>
                          <td className="py-2.5 px-2 text-right text-slate-200">
                            ${r.avg_final_bankroll.toLocaleString()}
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right font-semibold ${
                              r.avg_net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {r.avg_net_profit >= 0 ? '+' : ''}${r.avg_net_profit.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2 text-right text-slate-300">
                            {r.roi_on_wagered_pct.toFixed(2)}%
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right ${
                              r.ruin_rate_pct > 25 ? 'text-rose-400' : 'text-slate-300'
                            }`}
                          >
                            {r.ruin_rate_pct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-2 text-right text-emerald-400">
                            {r.target_hit_rate_pct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 pl-2 text-right text-amber-400">
                            {r.avg_max_drawdown_pct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Saved SQLite Experiments Log */}
      <div className="rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Historial de Experimentos Guardados (SQLite)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Todas las simulaciones ejecutadas quedan registradas para auditoría y exportación
            </p>
          </div>
          <button
            type="button"
            onClick={() => rouletteApi.downloadExport('csv', 'experiments')}
            className="min-h-[40px] sm:min-h-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F13] border border-white/12 text-xs font-medium text-slate-200 hover:border-[#C9A24D]/60 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Experimentos CSV
          </button>
        </div>

        {experiments.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Aún no hay experimentos guardados. Ejecuta una corrida Monte Carlo o Backtest arriba.
          </p>
        ) : (
          <div className="divide-y divide-white/6 text-xs">
            {experiments.slice(0, 8).map((exp) => (
              <div key={exp.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-slate-100">{exp.title}</span>
                  <span className="mx-2 text-white/20" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-400">{exp.created_at}</span>
                </div>
                <div className="font-mono tabular-nums text-slate-300">
                  {exp.kind === 'monte_carlo'
                    ? `RTP ${String(exp.summary.empirical_rtp_pct ?? '—')}% · χ²=${String(exp.summary.chi_squared ?? '—')} · p=${String(exp.summary.p_value ?? '—')}`
                    : `${Array.isArray(exp.summary.strategies) ? exp.summary.strategies.length : 0} estrategias · ${String(exp.summary.elapsed_ms ?? '—')} ms`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
