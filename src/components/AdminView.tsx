import React, { useEffect, useState } from 'react';
import {
  Download,
  HelpCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { rouletteApi } from '../services/api';
import {
  AMERICAN_WHEEL,
  getPocketColor,
  type EngineType,
  type SessionInfo,
  type TableConfig,
} from '../types/roulette';
import { HelpTip } from './HelpTooltip';
import { soundEngine } from '../utils/sound';

interface AdminViewProps {
  config: TableConfig;
  session: SessionInfo;
  sessions: SessionInfo[];
  onConfigSaved: (cfg: TableConfig) => void;
  onSessionsChanged: (
    active: SessionInfo,
    all: SessionInfo[],
    refreshFull?: boolean,
  ) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onOpenHelp: () => void;
}

const ENGINE_OPTIONS: Array<{ id: EngineType; title: string; desc: string }> = [
  {
    id: 'physics',
    title: 'Motor Físico 3D (Cinemática)',
    desc: 'Velocidad de rotor y bola, fricción de pista, 8 diamantes deflectores, rebote e inclinación.',
  },
  {
    id: 'csprng',
    title: 'CSPRNG Criptográfico (secrets)',
    desc: 'Entropía del sistema operativo; estándar de casinos electrónicos modernos.',
  },
  {
    id: 'prng_mt',
    title: 'Mersenne Twister (PRNG Semilla)',
    desc: 'Secuencia 100% reproducible por semilla para auditar y repetir experimentos exactos.',
  },
  {
    id: 'prng_lcg',
    title: 'LCG Clásico 32-bit (Estudio)',
    desc: 'Generador congruencial lineal histórico para estudiar periodicidad y artefactos.',
  },
];

export const AdminView: React.FC<AdminViewProps> = ({
  config,
  session,
  sessions,
  onConfigSaved,
  onSessionsChanged,
  onNotify,
  onOpenHelp,
}) => {
  const [draft, setDraft] = useState<TableConfig>(config);
  const [saving, setSaving] = useState(false);

  // Session creation & bankroll controls
  const [newSessionName, setNewSessionName] = useState('');
  const [newSessionBankroll, setNewSessionBankroll] = useState(2500);
  const [refillAmount, setRefillAmount] = useState(session.current_bankroll);
  const [selectedBiasWeight, setSelectedBiasWeight] = useState(2.5);
  const [busySession, setBusySession] = useState(false);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    setRefillAmount(session.current_bankroll);
  }, [session.id, session.current_bankroll]);

  const biasedCount = Object.keys(draft.bias_map).length;

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const res = await rouletteApi.updateConfig(draft);
      onConfigSaved(res.config);
      onNotify('Configuración guardada y aplicada al motor Python y la rueda 3D.');
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    try {
      const res = await rouletteApi.updateConfig({ reset_defaults: true });
      onConfigSaved(res.config);
      onNotify('Parámetros restaurados a valores calibrados de fábrica.');
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const togglePocketBias = (pocket: string) => {
    setDraft((prev) => {
      const next = { ...prev.bias_map };
      if (next[pocket] && Math.abs(next[pocket] - selectedBiasWeight) < 0.05) {
        delete next[pocket];
        soundEngine.playToggle(false);
      } else if (Math.abs(selectedBiasWeight - 1.0) < 0.05) {
        delete next[pocket];
        soundEngine.playToggle(false);
      } else {
        next[pocket] = selectedBiasWeight;
        soundEngine.playToggle(true);
      }
      return { ...prev, bias_map: next };
    });
  };

  const applySectorBias = (centerPocket: string, mult: number) => {
    const idx = AMERICAN_WHEEL.indexOf(centerPocket);
    if (idx < 0) return;
    soundEngine.playToggle(true);
    const next: Record<string, number> = {};
    for (let offset = -2; offset <= 2; offset++) {
      const p = AMERICAN_WHEEL[(idx + offset + 38) % 38];
      const weight = offset === 0 ? mult : Math.max(1.2, Number((1 + (mult - 1) * 0.65).toFixed(2)));
      next[p] = weight;
    }
    setDraft((prev) => ({ ...prev, bias_map: next }));
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSessionName.trim()) {
      onNotify('Escribe un nombre para la nueva sesión.', 'err');
      return;
    }
    setBusySession(true);
    try {
      const res = await rouletteApi.createSession(newSessionName.trim(), newSessionBankroll);
      setNewSessionName('');
      onSessionsChanged(res.session, res.sessions, true);
      onNotify(`Sesión "${res.session.name}" creada y activada.`);
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setBusySession(false);
    }
  };

  const handleActivateSession = async (sid: number) => {
    setBusySession(true);
    try {
      const res = await rouletteApi.activateSession(sid);
      onSessionsChanged(res.session, res.sessions, true);
      onNotify(`Sesión activa cambiada a "${res.session.name}".`);
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setBusySession(false);
    }
  };

  const handleResetSession = async (clearSpins: boolean) => {
    setBusySession(true);
    try {
      const res = await rouletteApi.resetSession(session.id, refillAmount, clearSpins);
      onSessionsChanged(res.session, res.sessions, true);
      onNotify(
        clearSpins
          ? 'Historial de giros reiniciado y banca actualizada.'
          : 'Banca de la sesión actualizada.',
      );
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setBusySession(false);
    }
  };

  const handleDeleteSession = async (sid: number) => {
    setBusySession(true);
    try {
      const res = await rouletteApi.deleteSession(sid);
      onSessionsChanged(res.session, res.sessions, true);
      onNotify('Sesión eliminada de la base de datos SQLite.');
    } catch (err) {
      onNotify((err as Error).message, 'err');
    } finally {
      setBusySession(false);
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5 sm:space-y-7">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/8 pb-4 sm:pb-5">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold text-[#F5EFE2] tracking-wide">
            Panel de Administración Interna y Calibración
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-400">
            Control directo del motor Python, física rotacional, inyección de sesgos mecánicos, reglas de casino y base SQLite
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onOpenHelp}
            className="min-h-[42px] sm:min-h-0 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141A21] border border-white/12 text-xs font-medium text-[#DFC07A] hover:border-[#C9A24D]/60 transition-colors whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Ayuda
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleResetDefaults}
            className="min-h-[42px] sm:min-h-0 flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141A21] border border-white/12 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveConfig}
            className="min-h-[42px] sm:min-h-0 flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Guardar Cambios
          </button>
        </div>
      </div>

      {/* Engine + Physics Calibration Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Engine Selector & Seed */}
        <div className="lg:col-span-6 rounded-xl bg-[#141A21] border border-white/8 p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">
            Motor de Generación en Python
            <HelpTip
              title="Motores Intercambiables"
              body="Compara un generador criptográfico (CSPRNG), generadores reproducibles por semilla (Mersenne Twister / LCG) y la simulación física rotacional de la rueda."
              tip="Pulsa 'Guardar Cambios' arriba para activar tu selección."
            />
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {ENGINE_OPTIONS.map((opt) => {
              const active = draft.engine === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    if (draft.engine !== opt.id) soundEngine.playTabSwitch();
                    setDraft((prev) => ({ ...prev, engine: opt.id }));
                  }}
                  className={`p-3.5 rounded-lg border text-left transition-colors ${
                    active
                      ? 'bg-[#C9A24D]/12 border-[#C9A24D]'
                      : 'bg-[#0B0F13] border-white/8 hover:border-white/20'
                  }`}
                >
                  <div className={`text-xs font-semibold ${active ? 'text-[#DFC07A]' : 'text-slate-100'}`}>
                    {opt.title}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-white/8">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                Semilla Determinista (MT / LCG)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  value={draft.seed}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, seed: Number(e.target.value) || 0 }))
                  }
                  className="flex-1 min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-3 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      seed: Math.floor(Math.random() * 90000000) + 1000000,
                    }))
                  }
                  title="Generar semilla aleatoria"
                  className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center px-2.5 rounded-lg bg-[#0B0F13] border border-white/12 text-slate-300 hover:border-[#C9A24D]/60"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                Paso actual PRNG: #{draft.prng_step}
              </p>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Mínimo ($)</label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={draft.table_min}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, table_min: Number(e.target.value) || 1 }))
                    }
                    className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Máximo ($)</label>
                  <input
                    type="number"
                    min={10}
                    max={250000}
                    value={draft.table_max}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, table_max: Number(e.target.value) || 100 }))
                    }
                    className="w-full min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={draft.surrender_rule}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, surrender_rule: e.target.checked }))
                  }
                  className="mt-0.5 accent-[#C9A24D]"
                />
                <span>
                  Regla <strong className="text-white">Surrender</strong> (Atlantic City) — devuelve 50% en suertes sencillas si cae 0/00 (ventaja baja a 2.63%)
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Rotational Physics Sliders */}
        <div className="lg:col-span-6 rounded-xl bg-[#141A21] border border-white/8 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Calibración de Física Rotacional y Deflectores
              <HelpTip
                title="Cinemática e Inclinación (Tilt)"
                body="Ajusta velocidades iniciales, fricción y dispersión en los 8 diamantes. Al subir la inclinación (Tilt), la rueda 3D se inclina visualmente y atrae la bola hacia el bolsillo más bajo."
                align="right"
              />
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              8 diamantes · 38 trastes
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(
              [
                { key: 'rotor_omega', label: 'Velocidad Rotor (rad/s)', min: 0.8, max: 5.5, step: 0.1 },
                { key: 'ball_omega', label: 'Velocidad Bola (rad/s)', min: 7.5, max: 20.0, step: 0.5 },
                { key: 'track_friction', label: 'Fricción de Pista (rad/s²)', min: 0.7, max: 3.2, step: 0.05 },
                { key: 'deflector_scatter', label: 'Dispersión Deflectores (σ)', min: 0.2, max: 5.5, step: 0.1 },
              ] as const
            ).map((sl) => (
              <div key={sl.key}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-300">{sl.label}</span>
                  <span className="font-mono tabular-nums text-[#DFC07A]">
                    {draft.physics[sl.key].toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={sl.min}
                  max={sl.max}
                  step={sl.step}
                  value={draft.physics[sl.key]}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      physics: { ...prev.physics, [sl.key]: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-[#C9A24D]"
                />
              </div>
            ))}
          </div>

          {/* Mechanical Wheel Tilt */}
          <div className="pt-3 border-t border-white/8 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-300">Inclinación Mecánica de la Rueda (Tilt)</span>
                <span className="font-mono tabular-nums text-amber-400">
                  {(draft.physics.wheel_tilt * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draft.physics.wheel_tilt}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    physics: { ...prev.physics, wheel_tilt: Number(e.target.value) },
                  }))
                }
                className="w-full accent-amber-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Inclina físicamente la rueda 3D y genera un pozo gravitacional hacia la casilla más baja.
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Punto más bajo de la inclinación
              </label>
              <select
                value={draft.physics.tilt_pocket}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    physics: { ...prev.physics, tilt_pocket: Number(e.target.value) },
                  }))
                }
                className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-3 py-2 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
              >
                {AMERICAN_WHEEL.map((p, idx) => (
                  <option key={p} value={idx}>
                    Índice #{idx + 1} — Casilla {p}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Mechanical Bias Injector */}
      <div className="rounded-xl bg-[#141A21] border border-white/8 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Inyector de Sesgo Mecánico por Casilla (Orden Físico)
              <HelpTip
                title="Prueba de Detección de Sesgo"
                body="Multiplica la probabilidad relativa de bolsillos específicos (por ejemplo, simular trastes gastados o un sector defectuoso). Al guardar, las casillas sesgadas se resaltan sobre el aro 3D."
              />
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Haz clic en cualquier casilla para aplicar un multiplicador de probabilidad · Las casillas sesgadas se resaltan en la rueda 3D ({biasedCount} activas)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-400">Peso:</span>
              {[0.5, 1.5, 2.5, 4.0].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setSelectedBiasWeight(w)}
                  className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded font-mono tabular-nums text-[11px] border transition-colors ${
                    selectedBiasWeight === w
                      ? 'bg-[#C9A24D] text-[#0B0F13] border-[#C9A24D] font-bold'
                      : 'bg-[#0B0F13] text-slate-300 border-white/12 hover:border-white/30'
                  }`}
                >
                  {w.toFixed(1)}x
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => applySectorBias('0', 2.5)}
              className="min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded bg-[#0B0F13] border border-amber-500/40 text-[11px] text-amber-300 hover:bg-amber-500/10"
            >
              Sesgar Sector 0
            </button>
            <button
              type="button"
              onClick={() => applySectorBias('00', 2.5)}
              className="min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded bg-[#0B0F13] border border-amber-500/40 text-[11px] text-amber-300 hover:bg-amber-500/10"
            >
              Sesgar Sector 00
            </button>
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, bias_map: {} }))}
              className="min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded bg-[#0B0F13] border border-white/12 text-[11px] text-slate-300 hover:text-white"
            >
              Limpiar Sesgos
            </button>
          </div>
        </div>

        <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-19 gap-1.5">
          {AMERICAN_WHEEL.map((pocket) => {
            const mult = draft.bias_map[pocket];
            const color = getPocketColor(pocket);
            return (
              <button
                key={pocket}
                type="button"
                onClick={() => togglePocketBias(pocket)}
                className={`min-h-[44px] rounded-lg p-1.5 sm:p-2 border text-center transition-colors ${
                  mult
                    ? mult > 1
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#0B0F13] border-white/8 text-slate-200 hover:border-white/25'
                }`}
              >
                <div
                  className={`font-mono tabular-nums text-xs font-bold ${
                    color === 'red' ? 'text-rose-400' : color === 'green' ? 'text-emerald-400' : 'text-slate-100'
                  }`}
                >
                  {pocket}
                </div>
                <div className="font-mono tabular-nums text-[10px] text-slate-400 mt-0.5">
                  {mult ? `${mult.toFixed(1)}x` : '1.0x'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* SQLite Sessions & Export Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sessions List */}
        <div className="lg:col-span-7 rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Sesiones de Investigación (SQLite Local)
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => rouletteApi.downloadExport('csv', 'spins', session.id)}
                className="min-h-[38px] sm:min-h-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F13] border border-white/12 text-[11px] font-medium text-slate-200 hover:border-[#C9A24D]/60"
              >
                <Download className="w-3 h-3" />
                Giros CSV
              </button>
              <button
                type="button"
                onClick={() => rouletteApi.downloadExport('json', 'all', session.id)}
                className="min-h-[38px] sm:min-h-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F13] border border-white/12 text-[11px] font-medium text-slate-200 hover:border-[#C9A24D]/60"
              >
                <Download className="w-3 h-3" />
                Todo JSON
              </button>
            </div>
          </div>

          <div className="divide-y divide-white/8">
            {sessions.map((s) => {
              const isActive = s.id === session.id;
              return (
                <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-medium ${isActive ? 'text-[#DFC07A]' : 'text-slate-100'}`}>
                        {s.name}
                      </span>
                      {isActive && (
                        <span className="text-[11px] font-medium text-emerald-400">
                          · Activa
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                      {s.spin_count} giros · Banca ${s.current_bankroll.toLocaleString()} · {s.created_at}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {!isActive && (
                      <button
                        type="button"
                        disabled={busySession}
                        onClick={() => handleActivateSession(s.id)}
                        className="min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#0B0F13] border border-white/12 text-xs text-slate-200 hover:border-[#C9A24D]/60"
                      >
                        Activar
                      </button>
                    )}
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        disabled={busySession}
                        onClick={() => handleDeleteSession(s.id)}
                        title="Eliminar sesión"
                        className="min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg bg-[#0B0F13] border border-white/10 text-slate-400 hover:text-rose-400 hover:border-rose-500/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Create New Session + Bankroll Reset */}
        <div className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleCreateSession}
            className="rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">Nueva Sesión de Estudio</h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nombre del experimento</label>
              <input
                type="text"
                placeholder="Ej. Test Rueda Inclinada 20%"
                value={newSessionName}
                onChange={(e) => setNewSessionName(e.target.value)}
                className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-3 py-2 text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Capital inicial ($)</label>
              <input
                type="number"
                min={10}
                max={10000000}
                value={newSessionBankroll}
                onChange={(e) => setNewSessionBankroll(Number(e.target.value))}
                className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-3 py-2 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
              />
            </div>
            <button
              type="submit"
              disabled={busySession}
              className="w-full min-h-[42px] flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Crear y Activar Sesión
            </button>
          </form>

          <div className="rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">
              Gestión de Banca ({session.name})
            </h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Ajustar capital actual ($)</label>
              <input
                type="number"
                min={10}
                max={10000000}
                value={refillAmount}
                onChange={(e) => setRefillAmount(Number(e.target.value))}
                className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-3 py-2 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busySession}
                onClick={() => handleResetSession(false)}
                className="min-h-[42px] sm:min-h-0 py-2 rounded-lg bg-[#0B0F13] border border-white/12 text-xs font-medium text-slate-200 hover:border-[#C9A24D]/60"
              >
                Actualizar Banca
              </button>
              <button
                type="button"
                disabled={busySession}
                onClick={() => handleResetSession(true)}
                className="min-h-[42px] sm:min-h-0 py-2 rounded-lg bg-rose-950/50 border border-rose-500/35 text-xs font-medium text-rose-200 hover:bg-rose-900/50"
              >
                Limpiar Giros y Banca
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
