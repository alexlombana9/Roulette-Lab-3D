import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Camera,
  Disc,
  Download,
  FlaskConical,
  HelpCircle,
  Music,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BettingDock } from './components/BettingDock';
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
import { rouletteApi } from './services/api';

const AnalyticsView = lazy(() =>
  import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView })),
);
const SimulatorView = lazy(() =>
  import('./components/SimulatorView').then((m) => ({ default: m.SimulatorView })),
);
const AdminView = lazy(() =>
  import('./components/AdminView').then((m) => ({ default: m.AdminView })),
);
const GuideView = lazy(() =>
  import('./components/GuideView').then((m) => ({ default: m.GuideView })),
);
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

  // 3D Camera, Audio, Optional Music & Dock collapse state (auto-collapsed on phones for unobstructed 3D view)
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('table');
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 768,
  );
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(false);
  const [musicVolume, setMusicVolume] = useState(0.35);
  const [loadingQuick, setLoadingQuick] = useState(false);

  // Export popover, contextual help & guided tour state
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [helpDrawerOpen, setHelpDrawerOpen] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [exportOpen]);

  const handleSelectTab = useCallback((nextTab: NavTab) => {
    setActiveTab((prev) => {
      if (prev !== nextTab) {
        soundEngine.playTabSwitch();
      }
      return nextTab;
    });
  }, []);

  const handleStartTour = useCallback(() => {
    soundEngine.playPanelToggle(true);
    setHelpDrawerOpen(false);
    setActiveTab(GUIDED_TOUR_STEPS[0].targetTab);
    setTourStepIndex(0);
  }, []);

  const handleTourStepChange = useCallback((nextIdx: number) => {
    const step = GUIDED_TOUR_STEPS[nextIdx];
    if (!step) return;
    soundEngine.playTabSwitch();
    setTourStepIndex(nextIdx);
    setActiveTab(step.targetTab);
  }, []);

  const notify = useCallback((msg: string, tone: 'ok' | 'err' = 'ok', silent = false) => {
    setToast({ msg, tone });
    if (!silent) {
      if (tone === 'err') {
        soundEngine.playError();
      } else {
        soundEngine.playSuccess();
      }
    }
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
    if (next) {
      soundEngine.playToggle(true);
    }
  };

  const handleToggleMusic = () => {
    const next = !musicEnabled;
    setMusicEnabled(next);
    soundEngine.setMusicEnabled(next);
    if (next) {
      soundEngine.setMusicVolume(musicVolume);
      soundEngine.playToggle(true);
    } else {
      soundEngine.playToggle(false);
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
    soundEngine.playWheelLaunch();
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
        true,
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

  const navItems: Array<{
    id: NavTab;
    label: string;
    mobileLabel: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'table', label: 'Mesa 3D', mobileLabel: 'Mesa', Icon: Disc },
    { id: 'analytics', label: 'Analítica', mobileLabel: 'Analítica', Icon: BarChart3 },
    { id: 'simulator', label: 'Simulador', mobileLabel: 'Simulador', Icon: FlaskConical },
    { id: 'admin', label: 'Administración', mobileLabel: 'Admin', Icon: SlidersHorizontal },
    { id: 'guide', label: 'Guía', mobileLabel: 'Guía', Icon: BookOpen },
  ];

  const biasedPocketsCount = labState ? Object.keys(labState.config.bias_map).length : 0;

  const viewFallback = (
    <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-400">
      Cargando módulo del laboratorio...
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#0B0F13] text-[#EEF1F4]">
      {introVisible && (
        <IntroSplash
          appReady={!loading}
          onComplete={() => setIntroVisible(false)}
        />
      )}

      {/* Top Bar Contract: 3 Zones on md+, compact Top App Bar on mobile */}
      <header className="sticky top-0 z-40 h-12 md:h-14 px-3.5 sm:px-6 border-b border-white/8 bg-[#0E1318] flex items-center justify-between gap-4 md:gap-8 shrink-0">
        {/* Zone 1: Single text element Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleSelectTab('table')}
          className="font-[family-name:var(--font-display)] text-sm sm:text-base font-semibold tracking-wider text-[#E6CD8E] hover:text-[#F5E6C4] transition-colors whitespace-nowrap shrink-0 min-h-[40px] flex items-center"
        >
          Roulette Lab 3D
        </button>

        {/* Zone 2: Clean single-line text navigation links (tablet/desktop) */}
        <nav className="hidden md:flex items-center gap-5 lg:gap-6 overflow-x-auto no-scrollbar">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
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
        <div ref={exportMenuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setExportOpen((o) => {
                soundEngine.playPanelToggle(!o);
                return !o;
              });
            }}
            className="flex items-center gap-1.5 px-3 sm:px-4 min-h-[36px] sm:min-h-[38px] rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exportar Datos</span>
            <span className="sm:hidden">Exportar</span>
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-2 w-56 rounded-xl bg-[#141A21] border border-white/12 shadow-xl py-1.5 z-50">
              <button
                type="button"
                onClick={() => handleExport('csv', 'spins')}
                className="w-full min-h-[42px] px-4 py-2 text-left text-xs text-slate-200 hover:bg-white/6 active:bg-white/10"
              >
                Giros de sesión (CSV)
              </button>
              <button
                type="button"
                onClick={() => handleExport('csv', 'experiments')}
                className="w-full min-h-[42px] px-4 py-2 text-left text-xs text-slate-200 hover:bg-white/6 active:bg-white/10"
              >
                Experimentos Monte Carlo (CSV)
              </button>
              <button
                type="button"
                onClick={() => handleExport('json', 'all')}
                className="w-full min-h-[42px] px-4 py-2 text-left text-xs text-slate-200 hover:bg-white/6 active:bg-white/10"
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
          <div className="flex-1 flex items-center justify-center p-6 sm:p-8">
            <div className="text-center space-y-2">
              <div className="font-[family-name:var(--font-display)] text-base sm:text-lg text-[#DFC07A]">
                Iniciando Motor Analítico y Escena 3D
              </div>
              <p className="text-xs text-slate-400">
                Calibrando la ruleta americana de 38 casillas...
              </p>
            </div>
          </div>
        ) : loadError || !labState ? (
          <div className="flex-1 flex items-center justify-center p-6 sm:p-8">
            <div className="max-w-md rounded-xl bg-[#141A21] border border-white/10 p-6 text-center space-y-3">
              <h2 className="text-sm font-semibold text-rose-400">
                No se pudo conectar con el servidor analítico
              </h2>
              <p className="text-xs text-slate-400">{loadError || 'Error desconocido'}</p>
              <button
                type="button"
                onClick={fetchState}
                className="px-4 min-h-[44px] rounded-lg bg-[#C9A24D] text-[#0B0F13] text-xs font-bold"
              >
                Reintentar Conexión
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* LIVE 3D ROULETTE VIEW */}
            {activeTab === 'table' && (
              <div className="relative flex-1 h-[calc(100dvh-6.5rem)] md:h-[calc(100dvh-3.5rem)] w-full overflow-hidden">
                <RouletteScene3D
                  activeSpin={activeSpinAnim}
                  cameraPreset={cameraPreset}
                  biasMap={labState.config.bias_map}
                  wheelTilt={labState.config.physics.wheel_tilt}
                  tiltPocket={labState.config.physics.tilt_pocket}
                  onSpinAnimationComplete={handleSpinAnimationComplete}
                />

                {/* Minimal Top Camera & Audio Strip (Single-row scrollable on phones, zero backdrop-filter over WebGL) */}
                <div className="pointer-events-none absolute top-2.5 sm:top-4 left-2.5 sm:left-4 right-2.5 sm:right-4 z-20 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                  <div className="pointer-events-auto max-w-full flex items-center gap-1 sm:gap-1.5 rounded-lg bg-[#0F141A] border border-white/10 px-2 py-1 sm:px-2.5 sm:py-1.5 overflow-x-auto no-scrollbar">
                    <Camera className="w-3.5 h-3.5 text-[#C9A24D] mr-0.5 shrink-0" />
                    {(
                      [
                        { id: 'table', label: 'Mesa' },
                        { id: 'wheel', label: 'Rueda' },
                        { id: 'top', label: 'Cenital' },
                        { id: 'follow', label: 'Bola' },
                      ] as const
                    ).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => {
                          if (cameraPreset !== cam.id) {
                            soundEngine.playCameraWhoosh();
                          }
                          setCameraPreset(cam.id);
                        }}
                        className={`px-2.5 min-h-[34px] sm:min-h-[28px] rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          cameraPreset === cam.id
                            ? 'bg-[#C9A24D] text-[#0B0F13] font-semibold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                    <span className="mx-0.5 sm:mx-1 h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={handleToggleAudio}
                      title={audioEnabled ? 'Silenciar efectos (SFX)' : 'Activar efectos (SFX)'}
                      aria-label={audioEnabled ? 'Silenciar efectos' : 'Activar efectos'}
                      className="flex items-center gap-1 px-2 min-h-[34px] sm:min-h-[28px] rounded text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500" />}
                      <span className="hidden sm:inline">SFX</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleMusic}
                      title={musicEnabled ? 'Detener música lounge' : 'Reproducir música lounge de fondo'}
                      aria-label={musicEnabled ? 'Detener música' : 'Activar música'}
                      className={`flex items-center gap-1 px-2 min-h-[34px] sm:min-h-[28px] rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        musicEnabled
                          ? 'bg-[#C9A24D]/20 text-[#DFC07A] border border-[#C9A24D]/50'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Music className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Música</span>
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
                        className="w-14 sm:w-16 accent-[#C9A24D] cursor-pointer shrink-0"
                      />
                    )}
                    <span className="mx-0.5 sm:mx-1 h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playPanelToggle(true);
                        setHelpDrawerOpen(true);
                      }}
                      aria-label="Abrir ayuda rápida"
                      className="flex items-center gap-1 px-2 min-h-[34px] sm:min-h-[28px] rounded text-[11px] font-medium text-[#DFC07A] hover:bg-white/8 transition-colors whitespace-nowrap shrink-0"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Ayuda</span>
                    </button>
                  </div>

                  {/* Quiet unboxed inline session metadata (visible on desktop/landscape tablets) */}
                  <div className="hidden lg:flex rounded-lg bg-[#0F141A] border border-white/10 px-3 py-1.5 text-xs text-slate-300 items-center gap-2 font-mono tabular-nums">
                    <span className="font-sans text-slate-200 max-w-[180px] truncate">{labState.session.name}</span>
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
                  onToggleCollapse={() => {
                    soundEngine.playCameraWhoosh();
                    setDockCollapsed((c) => !c);
                  }}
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

            {/* LAZY-LOADED LABORATORY VIEWS (with safe bottom padding for mobile nav bar) */}
            {activeTab === 'analytics' && (
              <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
                <Suspense fallback={viewFallback}>
                  <AnalyticsView
                    analytics={labState.analytics}
                    recentSpins={labState.recent_spins}
                    sessionName={labState.session.name}
                    loadingQuick={loadingQuick}
                    onQuickSpins={handleQuickSpins}
                    onOpenHelp={() => {
                      soundEngine.playPanelToggle(true);
                      setHelpDrawerOpen(true);
                    }}
                  />
                </Suspense>
              </div>
            )}

            {activeTab === 'simulator' && (
              <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
                <Suspense fallback={viewFallback}>
                  <SimulatorView
                    config={labState.config}
                    onNotify={notify}
                    onOpenHelp={() => {
                      soundEngine.playPanelToggle(true);
                      setHelpDrawerOpen(true);
                    }}
                  />
                </Suspense>
              </div>
            )}

            {activeTab === 'admin' && (
              <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
                <Suspense fallback={viewFallback}>
                  <AdminView
                    config={labState.config}
                    session={labState.session}
                    sessions={labState.sessions}
                    onConfigSaved={handleConfigSaved}
                    onSessionsChanged={handleSessionsChanged}
                    onNotify={notify}
                    onOpenHelp={() => {
                      soundEngine.playPanelToggle(true);
                      setHelpDrawerOpen(true);
                    }}
                  />
                </Suspense>
              </div>
            )}

            {activeTab === 'guide' && (
              <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
                <Suspense fallback={viewFallback}>
                  <GuideView
                    onNavigate={handleSelectTab}
                    onStartTour={handleStartTour}
                  />
                </Suspense>
              </div>
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Thumb Zone Ergonomics, <= 15% combined sticky height) */}
      <nav
        aria-label="Navegación principal móvil"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0E1318] border-t border-white/10 pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`relative flex flex-col items-center justify-center min-h-[44px] gap-0.5 transition-colors ${
                  active ? 'text-[#DFC07A]' : 'text-slate-400 active:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-3 h-[2px] bg-[#C9A24D] rounded-b" />
                )}
                <Icon className="w-[18px] h-[18px]" />
                <span className="text-[10px] font-medium tracking-tight leading-none">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Contextual Slide-Over Help Drawer (when on non-guide views) */}
      {activeTab !== 'guide' && (
        <ContextHelpDrawer
          open={helpDrawerOpen}
          currentView={activeTab}
          onClose={() => {
            soundEngine.playPanelToggle(false);
            setHelpDrawerOpen(false);
          }}
          onOpenFullGuide={() => handleSelectTab('guide')}
          onStartTour={handleStartTour}
        />
      )}

      {/* Interactive 6-Step Guided Tour Coach */}
      <GuidedTourBar
        stepIndex={tourStepIndex}
        onStepChange={handleTourStepChange}
        onClose={() => {
          soundEngine.playPanelToggle(false);
          setTourStepIndex(null);
        }}
      />

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed top-14 md:top-16 left-3 right-3 sm:left-auto sm:right-5 z-50 sm:max-w-sm rounded-lg px-4 py-2.5 text-xs font-medium shadow-xl border ${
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
