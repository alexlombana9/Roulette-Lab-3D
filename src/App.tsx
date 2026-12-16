import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Download, HelpCircle, Music, Volume2, VolumeX } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AnalyticsView } from './components/AnalyticsView';
import { BettingDock } from './components/BettingDock';
import { GuideView } from './components/GuideView';
import { IntroSplash } from './components/IntroSplash';
import {
  ContextHelpDrawer,
  GUIDED_TOUR_STEPS,
  GuidedTourBar,
  type AppSectionId,
} from './components/HelpTooltip';
import {
  RouletteScene3D,
  type ActiveSpinAnimation,
  type CameraPreset,
} from './components/RouletteScene3D';
import { SimulatorView } from './components/SimulatorView';
import { rouletteApi } from './services/api';
import type {
  LabStatePayload,
  PlacedBet,
  SessionInfo,
  SpinRecord,
  SpinResponsePayload,
  TableConfig,
} from './types/roulette';
import { soundEngine } from './utils/sound';

type NavTab = AppSectionId;

const ENGINE_NAMES: Record<string, string> = {
  physics: 'Física 3D',
  csprng: 'CSPRNG',
  prng_mt: 'Mersenne Twister',
  prng_lcg: 'LCG 32-bit',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('table');
  const [labState, setLabState] = useState<LabStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [introVisible, setIntroVisible] = useState(true);

  // Betting & 3D Spin state
  const [bets, setBets] = useState<PlacedBet[]>([]);
  const [lastBets, setLastBets] = useState<PlacedBet[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [activeSpinAnim, setActiveSpinAnim] = useState<ActiveSpinAnimation | null>(null);
  const [lastSettledSpin, setLastSettledSpin] = useState<SpinRecord | null>(null);
  const pendingSpinPayloadRef = useRef<SpinResponsePayload | null>(null);

  // 3D Camera, Audio, Optional Music & Dock collapse state
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('table');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(false);
  const [musicVolume, setMusicVolume] = useState(0.35);
  const [loadingQuick, setLoadingQuick] = useState(false);

  // Export popover, contextual help & guided tour state
  const [exportOpen, setExportOpen] = useState(false);
  const [helpDrawerOpen, setHelpDrawerOpen] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  const handleStartTour = useCallback(() => {
    setHelpDrawerOpen(false);
    setActiveTab(GUIDED_TOUR_STEPS[0].targetTab);
    setTourStepIndex(0);
  }, []);

  const handleTourStepChange = useCallback((nextIdx: number) => {
    const step = GUIDED_TOUR_STEPS[nextIdx];
    if (!step) return;
    setTourStepIndex(nextIdx);
    setActiveTab(step.targetTab);
  }, []);

  const notify = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchState = useCallback(async () => {
    try {
      const data = await rouletteApi.getState();
      setLabState(data);
      if (data.recent_spins.length > 0) {
        setLastSettledSpin(data.recent_spins[0]);
      } else {
        setLastSettledSpin(null);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  useEffect(() => {
    return () => {
      soundEngine.setMusicEnabled(false);
    };
  }, []);

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    soundEngine.enabled = next;
  };

  const handleToggleMusic = () => {
    const next = !musicEnabled;
    setMusicEnabled(next);
    soundEngine.setMusicEnabled(next);
    if (next) {
      soundEngine.setMusicVolume(musicVolume);
    }
  };

  const handleMusicVolumeChange = (val: number) => {
    setMusicVolume(val);
    soundEngine.setMusicVolume(val);
  };

  const handleAddBet = (incoming: Omit<PlacedBet, 'id'>) => {
    if (!labState || spinning) return;
    const currentTotal = bets.reduce((acc, b) => acc + b.amount, 0);
    if (currentTotal + incoming.amount > labState.session.current_bankroll + 1e-6) {
      notify('Saldo insuficiente para añadir esta ficha.', 'err');
      return;
    }
    if (incoming.amount < labState.config.table_min || incoming.amount > labState.config.table_max) {
      notify(
        `La apuesta debe estar entre $${labState.config.table_min} y $${labState.config.table_max}.`,
        'err',
      );
      return;
    }

    const key = incoming.selection
      ? `${incoming.type}:${incoming.selection}`
      : `${incoming.type}:${(incoming.numbers || []).join(',')}`;

    setBets((prev) => {
      const idx = prev.findIndex((b) => {
        const bKey = b.selection
          ? `${b.type}:${b.selection}`
          : `${b.type}:${(b.numbers || []).join(',')}`;
        return bKey === key;
      });
      if (idx >= 0) {
        const merged = prev[idx].amount + incoming.amount;
        if (merged > labState.config.table_max) {
          notify(`Límite máximo por apuesta alcanzado ($${labState.config.table_max}).`, 'err');
          return prev;
        }
        const copy = [...prev];
        copy[idx] = { ...copy[idx], amount: merged };
        return copy;
      }
      return [...prev, { ...incoming, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }];
    });
  };

  const handleUndoBet = () => {
    setBets((prev) => prev.slice(0, -1));
    soundEngine.playChipSweep();
  };
  const handleClearBets = () => {
    setBets([]);
    soundEngine.playChipSweep();
  };

  const handleDoubleBets = () => {
    if (!labState || bets.length === 0) return;
    const doubledTotal = bets.reduce((acc, b) => acc + b.amount * 2, 0);
    if (doubledTotal > labState.session.current_bankroll) {
      notify('Saldo insuficiente para duplicar todas las apuestas.', 'err');
      return;
    }
    if (bets.some((b) => b.amount * 2 > labState.config.table_max)) {
      notify(`Una apuesta supera el tope de mesa ($${labState.config.table_max}).`, 'err');
      return;
    }
    setBets((prev) => prev.map((b) => ({ ...b, amount: b.amount * 2 })));
    soundEngine.playChipCascade(Math.min(8, bets.length + 2));
  };

  const handleRepeatBets = () => {
    if (!labState || lastBets.length === 0) return;
    const reqTotal = lastBets.reduce((acc, b) => acc + b.amount, 0);
    if (reqTotal > labState.session.current_bankroll) {
      notify('Saldo insuficiente para repetir la jugada anterior.', 'err');
      return;
    }
    setBets(lastBets.map((b) => ({ ...b, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` })));
    soundEngine.playChipCascade(Math.min(8, lastBets.length + 1));
  };

  const handleSpin = async () => {
    if (!labState || spinning) return;
    setSpinning(true);
    try {
      const response = await rouletteApi.spin(bets);
      if (bets.length > 0) {
        setLastBets(bets);
      }
      pendingSpinPayloadRef.current = response;
      setActiveSpinAnim({
        spinId: response.spin.id,
        pocketIndex: response.spin.wheel_index,
        pocketLabel: response.spin.pocket,
        color: response.spin.color,
        kinematics: response.spin.kinematics,
        won: response.payout.net_profit > 0,
      });
    } catch (err) {
      setSpinning(false);
      notify((err as Error).message, 'err');
    }
  };

  const handleSpinAnimationComplete = useCallback((spinId: number) => {
    const payload = pendingSpinPayloadRef.current;
    if (!payload || payload.spin.id !== spinId) {
      setSpinning(false);
      return;
    }
    pendingSpinPayloadRef.current = null;
    setSpinning(false);
    setLastSettledSpin(payload.spin);
    setLabState((prev) =>
      prev
        ? {
            ...prev,
            session: payload.session,
            config: payload.config,
            recent_spins: payload.recent_spins,
            analytics: payload.analytics,
          }
        : prev,
    );
    setBets([]);
    if (payload.payout.total_wagered > 0) {
      const net = payload.payout.net_profit;
      notify(
        `Casilla ${payload.spin.pocket} (${payload.spin.color === 'red' ? 'Rojo' : payload.spin.color === 'black' ? 'Negro' : 'Verde'}) · ${
          net >= 0 ? `Ganancia +$${net.toFixed(2)}` : `Resultado -$${Math.abs(net).toFixed(2)}`
        }`,
        net >= 0 ? 'ok' : 'err',
      );
    }
  }, [notify]);

  const handleQuickSpins = async (count: number) => {
    if (loadingQuick || spinning) return;
    setLoadingQuick(true);
    try {
      const res = await rouletteApi.quickSpins(count);
      setLabState((prev) =>
        prev
          ? {
              ...prev,
              session: res.session,
              recent_spins: res.recent_spins,
              analytics: res.analytics,
            }
          : prev,
      );
      if (res.recent_spins.length > 0) {
        setLastSettledSpin(res.recent_spins[0]);
      }
      notify(`+${res.added} giros registrados en SQLite por el motor Python.`);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setLoadingQuick(false);
    }
  };

  const handleConfigSaved = (cfg: TableConfig) => {
    setLabState((prev) => (prev ? { ...prev, config: cfg } : prev));
  };

  const handleSessionsChanged = (
    active: SessionInfo,
    all: SessionInfo[],
    refreshFull = false,
  ) => {
    setLabState((prev) => (prev ? { ...prev, session: active, sessions: all } : prev));
    if (refreshFull) {
      setBets([]);
      fetchState();
    }
  };

  const handleExport = async (fmt: 'csv' | 'json', scope: 'spins' | 'experiments' | 'all') => {
    setExportOpen(false);
    try {
      await rouletteApi.downloadExport(fmt, scope, labState?.session.id);
      notify(`Archivo ${fmt.toUpperCase()} descargado correctamente.`);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'table', label: 'Mesa 3D' },
    { id: 'analytics', label: 'Analítica' },
    { id: 'simulator', label: 'Simulador' },
    { id: 'admin', label: 'Administración' },
    { id: 'guide', label: 'Guía' },
  ];

  const biasedPocketsCount = labState ? Object.keys(labState.config.bias_map).length : 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F13] text-[#EEF1F4]">
      {introVisible && (
        <IntroSplash
          appReady={!loading}
          onComplete={() => setIntroVisible(false)}
        />
      )}

      {/* Top Bar Contract: Exactly 3 Zones separated by gap-8 */}
      <header className="relative z-40 h-14 px-6 border-b border-white/8 bg-[#0E1318] flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single text element Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('table')}
          className="font-[family-name:var(--font-display)] text-base font-semibold tracking-wider text-[#E6CD8E] hover:text-[#F5E6C4] transition-colors whitespace-nowrap shrink-0"
        >
          Roulette Lab 3D
        </button>

        {/* Zone 2: 4 Clean single-line text navigation links */}
        <nav className="flex items-center gap-6 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-[#F5EFE2]' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#C9A24D]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action Button */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setExportOpen((o) => !o)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Datos
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-2 w-52 rounded-lg bg-[#141A21] border border-white/12 shadow-xl py-1.5 z-50">
              <button
                type="button"
                onClick={() => handleExport('csv', 'spins')}
                className="w-full px-3.5 py-2 text-left text-xs text-slate-200 hover:bg-white/6"
              >
                Giros de sesión (CSV)
              </button>
              <button
                type="button"
                onClick={() => handleExport('csv', 'experiments')}
                className="w-full px-3.5 py-2 text-left text-xs text-slate-200 hover:bg-white/6"
              >
                Experimentos Monte Carlo (CSV)
              </button>
              <button
                type="button"
                onClick={() => handleExport('json', 'all')}
                className="w-full px-3.5 py-2 text-left text-xs text-slate-200 hover:bg-white/6"
              >
                Base completa + Config (JSON)
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="flex-1 relative flex flex-col">
        {loading ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center space-y-2">
              <div className="font-[family-name:var(--font-display)] text-lg text-[#DFC07A]">
                Iniciando Motor Analítico Python y Escena 3D
              </div>
              <p className="text-xs text-slate-400">
                Conectando base de datos local SQLite y calibrando la rueda americana de 38 casillas...
              </p>
            </div>
          </div>
        ) : loadError || !labState ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="max-w-md rounded-xl bg-[#141A21] border border-white/10 p-6 text-center space-y-3">
              <h2 className="text-sm font-semibold text-rose-400">
                No se pudo conectar con el motor Python
              </h2>
              <p className="text-xs text-slate-400">{loadError || 'Error desconocido'}</p>
              <button
                type="button"
                onClick={fetchState}
                className="px-4 py-2 rounded-lg bg-[#C9A24D] text-[#0B0F13] text-xs font-bold"
              >
                Reintentar Conexión
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* LIVE 3D ROULETTE VIEW */}
            {activeTab === 'table' && (
              <div className="relative flex-1 min-h-[calc(100vh-3.5rem)] w-full overflow-hidden">
                <RouletteScene3D
                  activeSpin={activeSpinAnim}
                  cameraPreset={cameraPreset}
                  biasMap={labState.config.bias_map}
                  wheelTilt={labState.config.physics.wheel_tilt}
                  tiltPocket={labState.config.physics.tilt_pocket}
                  onSpinAnimationComplete={handleSpinAnimationComplete}
                />

                {/* Minimal Top-Left Unobtrusive Camera & Telemetry Strip (No backdrop-filter over WebGL) */}
                <div className="pointer-events-none absolute top-4 left-4 right-4 z-20 flex flex-wrap items-center justify-between gap-3">
                  <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-lg bg-[#0F141A] border border-white/10 px-2.5 py-1.5">
                    <Camera className="w-3.5 h-3.5 text-[#C9A24D] mr-0.5" />
                    {(
                      [
                        { id: 'table', label: 'Mesa' },
                        { id: 'wheel', label: 'Rueda' },
                        { id: 'top', label: 'Cenital' },
                        { id: 'follow', label: 'Seguir Bola' },
                      ] as const
                    ).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => setCameraPreset(cam.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          cameraPreset === cam.id
                            ? 'bg-[#C9A24D] text-[#0B0F13] font-semibold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                    <span className="mx-1 h-4 w-px bg-white/10" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={handleToggleAudio}
                      title={audioEnabled ? 'Silenciar efectos (SFX)' : 'Activar efectos (SFX)'}
                      className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500" />}
                      SFX
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleMusic}
                      title={musicEnabled ? 'Detener música lounge' : 'Reproducir música lounge de fondo'}
                      className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        musicEnabled
                          ? 'bg-[#C9A24D]/20 text-[#DFC07A] border border-[#C9A24D]/50'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Music className="w-3.5 h-3.5" />
                      Música
                    </button>
                    {musicEnabled && (
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={musicVolume}
                        aria-label="Volumen de música de fondo"
                        onChange={(e) => handleMusicVolumeChange(Number(e.target.value))}
                        className="w-16 accent-[#C9A24D] cursor-pointer"
                      />
                    )}
                    <span className="mx-1 h-4 w-px bg-white/10" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => setHelpDrawerOpen(true)}
                      className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#DFC07A] hover:bg-white/8 transition-colors whitespace-nowrap shrink-0"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      Ayuda
                    </button>
                  </div>

                  {/* Quiet unboxed inline session metadata */}
                  <div className="rounded-lg bg-[#0F141A] border border-white/10 px-3 py-1.5 text-xs text-slate-300 flex flex-wrap items-center gap-2 font-mono tabular-nums">
                    <span className="font-sans text-slate-200">{labState.session.name}</span>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span>Motor: {ENGINE_NAMES[labState.config.engine] || labState.config.engine}</span>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span>{labState.analytics.total_spins} giros</span>
                    {(biasedPocketsCount > 0 || labState.config.physics.wheel_tilt > 0) && (
                      <>
                        <span className="text-white/20" aria-hidden="true">·</span>
                        <span className="text-amber-400">Sesgo activo</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Collapsible Bottom Casino Betting Dock */}
                <BettingDock
                  bankroll={labState.session.current_bankroll}
                  tableMin={labState.config.table_min}
                  tableMax={labState.config.table_max}
                  bets={bets}
                  lastBets={lastBets}
                  spinning={spinning}
                  recentSpins={labState.recent_spins}
                  lastResult={lastSettledSpin}
                  collapsed={dockCollapsed}
                  onToggleCollapse={() => setDockCollapsed((c) => !c)}
                  onAddBet={handleAddBet}
                  onUndoBet={handleUndoBet}
                  onClearBets={handleClearBets}
                  onDoubleBets={handleDoubleBets}
                  onRepeatBets={handleRepeatBets}
                  onSpin={handleSpin}
                  onQuickSpins={handleQuickSpins}
                />
              </div>
            )}

            {/* PYTHON ANALYTICS VIEW */}
            {activeTab === 'analytics' && (
              <div className="flex-1 overflow-y-auto">
                <AnalyticsView
                  analytics={labState.analytics}
                  recentSpins={labState.recent_spins}
                  sessionName={labState.session.name}
                  loadingQuick={loadingQuick}
                  onQuickSpins={handleQuickSpins}
                  onOpenHelp={() => setHelpDrawerOpen(true)}
                />
              </div>
            )}

            {/* MONTE CARLO & BACKTESTER VIEW */}
            {activeTab === 'simulator' && (
              <div className="flex-1 overflow-y-auto">
                <SimulatorView
                  config={labState.config}
                  onNotify={notify}
                  onOpenHelp={() => setHelpDrawerOpen(true)}
                />
              </div>
            )}

            {/* INTERNAL ADMINISTRATION VIEW */}
            {activeTab === 'admin' && (
              <div className="flex-1 overflow-y-auto">
                <AdminView
                  config={labState.config}
                  session={labState.session}
                  sessions={labState.sessions}
                  onConfigSaved={handleConfigSaved}
                  onSessionsChanged={handleSessionsChanged}
                  onNotify={notify}
                  onOpenHelp={() => setHelpDrawerOpen(true)}
                />
              </div>
            )}

            {/* INTERACTIVE DYNAMIC GUIDE VIEW */}
            {activeTab === 'guide' && (
              <div className="flex-1 overflow-y-auto">
                <GuideView
                  onNavigate={(tab) => setActiveTab(tab)}
                  onStartTour={handleStartTour}
                />
              </div>
            )}
          </>
        )}
      </main>

      {/* Contextual Slide-Over Help Drawer (when on non-guide views) */}
      {activeTab !== 'guide' && (
        <ContextHelpDrawer
          open={helpDrawerOpen}
          currentView={activeTab}
          onClose={() => setHelpDrawerOpen(false)}
          onOpenFullGuide={() => setActiveTab('guide')}
          onStartTour={handleStartTour}
        />
      )}

      {/* Interactive 6-Step Guided Tour Coach */}
      <GuidedTourBar
        stepIndex={tourStepIndex}
        onStepChange={handleTourStepChange}
        onClose={() => setTourStepIndex(null)}
      />

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed top-16 right-5 z-50 max-w-sm rounded-lg px-4 py-2.5 text-xs font-medium shadow-xl border ${
            toast.tone === 'err'
              ? 'bg-[#2A1215] border-rose-500/40 text-rose-100'
              : 'bg-[#141A21] border-[#C9A24D]/50 text-[#F5EFE2]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
