import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { soundEngine } from '../utils/sound';

interface IntroSplashProps {
  /** True once backend state is ready (or errored so user can see recovery UI). */
  appReady: boolean;
  /** Called once the exit transition has finished and the overlay can unmount. */
  onComplete: () => void;
}

const POCKET_COUNT = 38;
const POCKET_TICKS = Array.from({ length: POCKET_COUNT }, (_, idx) => {
  const angleDeg = (idx * 360) / POCKET_COUNT;
  const isZero = idx === 0 || idx === 19;
  const isRed = !isZero && idx % 2 === 1;
  return { idx, angleDeg, isZero, isRed };
});

export const IntroSplash: React.FC<IntroSplashProps> = ({ appReady, onComplete }) => {
  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);
  const [audioPlayed, setAudioPlayed] = useState(false);
  const [enteringWithAudio, setEnteringWithAudio] = useState(false);

  const completedRef = useRef(false);
  const exitingRef = useRef(false);
  const enteringRef = useRef(false);
  const introPlayedRef = useRef(false);
  const appReadyRef = useRef(appReady);
  appReadyRef.current = appReady;

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const finishExit = useCallback(
    (playRevealChime: boolean) => {
      if (exitingRef.current) return;
      exitingRef.current = true;
      setProgress(100);
      setExiting(true);
      if (playRevealChime) {
        soundEngine.playIntroReveal();
      }
      const exitMs = reducedMotion ? 160 : 620;
      window.setTimeout(() => {
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete();
        }
      }, exitMs);
    },
    [onComplete, reducedMotion],
  );

  // Attempt immediate startup audio on mount (works when browser permits autoplay).
  // If browser autoplay policy suspends AudioContext on a cold published visit,
  // arm a tap/key unlock during loading AND present the gold "Entrar al Laboratorio" button at 100%.
  useEffect(() => {
    const startedImmediately = soundEngine.playIntroStartup();
    if (startedImmediately) {
      introPlayedRef.current = true;
      setAudioPlayed(true);
      return;
    }

    const onEarlyGesture = async () => {
      if (introPlayedRef.current || exitingRef.current || enteringRef.current) return;
      const ok = await soundEngine.unlockAndPlayIntro();
      if (ok) {
        introPlayedRef.current = true;
        setAudioPlayed(true);
      }
    };

    window.addEventListener('pointerdown', onEarlyGesture, { once: true, passive: true });
    window.addEventListener('keydown', onEarlyGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onEarlyGesture);
      window.removeEventListener('keydown', onEarlyGesture);
    };
  }, []);

  // Single continuous RAF progress animation (holds smoothly at 88% if backend is still loading)
  useEffect(() => {
    const minDuration = reducedMotion ? 600 : 1850;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / minDuration);
      const eased = 1 - Math.pow(1 - ratio, 3);

      if (!exitingRef.current) {
        const cap = appReadyRef.current ? 100 : 88;
        setProgress(Math.round(eased * cap));
      }

      if (ratio >= 1) {
        setMinElapsed(true);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  // Keep progress snapped to 100% once backend is ready and min showcase time elapsed
  useEffect(() => {
    if (minElapsed && appReady && !exitingRef.current && !enteringRef.current) {
      setProgress(100);
      // Auto-enter smoothly ONLY when startup audio already played (autoplay allowed or early tap).
      // Otherwise wait for the user's single click on "Entrar al Laboratorio" so they always hear the startup chime!
      if (audioPlayed) {
        const settleTimer = window.setTimeout(() => {
          finishExit(true);
        }, reducedMotion ? 100 : 420);
        return () => window.clearTimeout(settleTimer);
      }
    }
  }, [minElapsed, appReady, audioPlayed, finishExit, reducedMotion]);

  const handleEnterWithAudio = useCallback(async () => {
    if (exitingRef.current || enteringRef.current) return;
    enteringRef.current = true;
    setEnteringWithAudio(true);

    if (!introPlayedRef.current) {
      const ok = await soundEngine.unlockAndPlayIntro();
      if (ok) {
        introPlayedRef.current = true;
        setAudioPlayed(true);
      }
      // Let the lush startup chime bloom cleanly before lifting the curtain
      window.setTimeout(() => {
        finishExit(false);
      }, reducedMotion ? 140 : 880);
    } else {
      finishExit(true);
    }
  }, [finishExit, reducedMotion]);

  const handleEnterSilent = () => {
    if (exitingRef.current) return;
    finishExit(false);
  };

  // Allow Enter to start with audio, or Escape to exit immediately
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finishExit(false);
      } else if (e.key === 'Enter' && appReadyRef.current) {
        void handleEnterWithAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finishExit, handleEnterWithAudio]);

  const awaitingUserEntry = minElapsed && appReady && !audioPlayed;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Cargando Roulette Lab 3D"
      className={`fixed inset-0 z-[60] flex flex-col items-center justify-center px-6 select-none overflow-hidden bg-[#0B0F13] bg-[radial-gradient(circle_at_50%_40%,#10251E_0%,#0B0F13_55%,#070A0D_100%)] transition-[opacity,transform] duration-600 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        exiting ? 'opacity-0 scale-[1.025] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle architectural concentric ring backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[540px] h-[540px] rounded-full border border-[#C9A24D]/[0.06]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[760px] h-[760px] rounded-full border border-white/[0.03]"
      />

      {/* Centered Presentation Stage */}
      <div className="relative z-10 max-w-xl w-full flex flex-col items-center text-center">
        {/* Precision 38-Pocket American Roulette Brass Emblem */}
        <div className="intro-fade-up [animation-delay:60ms] relative w-24 h-24 sm:w-32 sm:h-32 mb-6 sm:mb-8 flex items-center justify-center">
          <svg
            viewBox="0 0 160 160"
            className="w-full h-full overflow-visible"
            aria-hidden="true"
          >
            {/* Outer mahogany & brass bezel */}
            <circle
              cx="80"
              cy="80"
              r="74"
              fill="#0E1318"
              stroke="#C9A24D"
              strokeWidth="1.25"
              strokeOpacity="0.55"
            />
            <circle
              cx="80"
              cy="80"
              r="64"
              fill="none"
              stroke="#C9A24D"
              strokeWidth="0.75"
              strokeOpacity="0.28"
            />

            {/* Rotating 38-pocket rotor */}
            <g className="intro-wheel-spin">
              {POCKET_TICKS.map((t) => (
                <line
                  key={t.idx}
                  x1="80"
                  y1="21"
                  x2="80"
                  y2={t.isZero ? '32' : '29'}
                  stroke={t.isZero ? '#10B981' : t.isRed ? '#C9A24D' : '#64748B'}
                  strokeWidth={t.isZero ? '2' : '1.15'}
                  strokeOpacity={t.isZero ? '0.95' : t.isRed ? '0.78' : '0.45'}
                  transform={`rotate(${t.angleDeg} 80 80)`}
                />
              ))}
              {/* Inner pocket ring */}
              <circle
                cx="80"
                cy="80"
                r="46"
                fill="#111820"
                stroke="#C9A24D"
                strokeWidth="1"
                strokeOpacity="0.45"
              />
              {/* 4-arm classic brass turret finial */}
              <line x1="80" y1="48" x2="80" y2="112" stroke="#DFC07A" strokeWidth="1.4" strokeOpacity="0.7" />
              <line x1="48" y1="80" x2="112" y2="80" stroke="#DFC07A" strokeWidth="1.4" strokeOpacity="0.7" />
              <circle cx="80" cy="48" r="2.6" fill="#DFC07A" />
              <circle cx="80" cy="112" r="2.6" fill="#DFC07A" />
              <circle cx="48" cy="80" r="2.6" fill="#DFC07A" />
              <circle cx="112" cy="80" r="2.6" fill="#DFC07A" />
              <circle
                cx="80"
                cy="80"
                r="9"
                fill="#0E1318"
                stroke="#DFC07A"
                strokeWidth="1.6"
              />
              <circle cx="80" cy="80" r="3" fill="#DFC07A" />
            </g>

            {/* Counter-orbiting ivory roulette ball */}
            <g className="intro-ball-orbit">
              <circle cx="80" cy="12" r="3.4" fill="#F8F5EC" />
            </g>
          </svg>
        </div>

        {/* Project Title */}
        <h1 className="intro-fade-up [animation-delay:180ms] font-[family-name:var(--font-display)] text-[clamp(2rem,5vw,3.35rem)] font-semibold tracking-[0.06em] text-[#F5EFE2] leading-tight text-balance">
          Roulette Lab 3D
        </h1>

        {/* Concise Subtitle */}
        <p className="intro-fade-up [animation-delay:300ms] mt-3 text-sm sm:text-[15px] text-slate-200 max-w-md leading-relaxed">
          Simulación interactiva 3D, física rotacional y analítica estadística de ruleta americana
        </p>

        {/* Expanding Hairline Brass Divider */}
        <div
          aria-hidden="true"
          className="intro-rule-expand [animation-delay:400ms] mt-6 sm:mt-7 mb-6 sm:mb-7 h-px w-36 bg-gradient-to-r from-transparent via-[#C9A24D]/80 to-transparent"
        />

        {/* Creator Attribution */}
        <div className="intro-fade-up [animation-delay:480ms] space-y-1.5">
          <div className="text-xs text-slate-300 tracking-wide">
            Desarrollado por
          </div>
          <div className="font-[family-name:var(--font-display)] text-lg sm:text-xl font-medium tracking-[0.03em] text-[#E6CA88]">
            Sebastian Alexander Pava Lombana
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs sm:text-[13px] text-slate-300">
            <span>Ingeniero de Sistemas</span>
            <span aria-hidden="true" className="text-[#C9A24D]/80">·</span>
            <span>Desarrollador de Software FullStack</span>
          </div>
        </div>

        {/* Hairline Fluid Progress Bar OR Ready-to-Enter Audio Gate */}
        <div className="intro-fade-up [animation-delay:580ms] mt-8 sm:mt-10 w-64 sm:w-72 flex flex-col items-center">
          <div className="h-[2px] w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full w-full origin-left bg-gradient-to-r from-[#C9A24D] via-[#F0D694] to-[#C9A24D] transition-transform duration-200 ease-out"
              style={{ transform: `scaleX(${progress / 100})` }}
            />
          </div>
          <div className="w-full mt-2.5 flex items-center justify-between text-[11px] text-slate-300">
            <span>
              {enteringWithAudio
                ? 'Iniciando sonido y mesa 3D...'
                : appReady && progress >= 98
                  ? 'Mesa 3D calibrada'
                  : 'Calibrando mesa 3D y motor analítico'}
            </span>
            <span className="font-mono tabular-nums text-[#E6CA88]">{progress}%</span>
          </div>

          {awaitingUserEntry && (
            <div className="mt-6 flex flex-col items-center gap-2.5 w-full">
              <button
                type="button"
                disabled={enteringWithAudio}
                onClick={handleEnterWithAudio}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#C9A24D] hover:bg-[#DFC07A] active:scale-[0.98] text-[#0B0F13] text-xs sm:text-sm font-bold tracking-wide shadow-lg transition-all disabled:opacity-75"
              >
                <Volume2 className="w-4 h-4 shrink-0" />
                {enteringWithAudio ? 'Entrando al Laboratorio...' : 'Entrar al Laboratorio'}
              </button>
              <button
                type="button"
                onClick={handleEnterSilent}
                className="px-3 py-1.5 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
              >
                Entrar sin sonido
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Discreet Skip Action (shown only during active progress before button appears) */}
      {!awaitingUserEntry && (
        <button
          type="button"
          onClick={handleEnterWithAudio}
          className="intro-fade-up [animation-delay:750ms] absolute bottom-7 px-4 py-2 text-xs text-slate-300 hover:text-[#F5EFE2] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C9A24D] rounded-md"
        >
          Entrar directamente
        </button>
      )}
    </div>
  );
};
