import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  HelpCircle,
  X,
} from 'lucide-react';
import { soundEngine } from '../utils/sound';

export type AppSectionId = 'table' | 'analytics' | 'simulator' | 'admin' | 'guide';

interface HelpTipProps {
  title: string;
  body: string;
  tip?: string;
  align?: 'left' | 'right';
}

/** Interactive contextual help popover button for scientific & casino concepts. */
export const HelpTip: React.FC<HelpTipProps> = ({
  title,
  body,
  tip,
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="relative inline-flex items-center align-middle ml-1.5">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => {
            soundEngine.playPanelToggle(!v);
            return !v;
          });
        }}
        aria-label={`Ayuda sobre ${title}`}
        aria-expanded={open}
        className={`inline-flex items-center justify-center min-w-[26px] min-h-[26px] -m-1.5 rounded-full transition-colors ${
          open
            ? 'text-[#0B0F13]'
            : 'text-slate-400 hover:text-[#DFC07A] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C9A24D]'
        }`}
      >
        <span
          className={`inline-flex items-center justify-center w-4 h-4 rounded-full ${
            open ? 'bg-[#C9A24D]' : ''
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={title}
          className={`absolute top-6 z-50 w-[min(18rem,calc(100vw-2rem))] rounded-lg bg-[#11171E] border border-[#C9A24D]/45 shadow-2xl p-3.5 text-left ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-[#DFC07A] leading-snug">
              {title}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-400 hover:text-white shrink-0"
              aria-label="Cerrar ayuda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-300 leading-relaxed font-normal">
            {body}
          </p>
          {tip && (
            <p className="mt-2 pt-2 border-t border-white/10 text-[11px] text-emerald-300/90 leading-relaxed font-normal">
              Consejo: {tip}
            </p>
          )}
        </div>
      )}
    </span>
  );
};

interface ContextHelpItem {
  title: string;
  desc: string;
}

const CONTEXT_HELP_BY_VIEW: Record<
  Exclude<AppSectionId, 'guide'>,
  { heading: string; summary: string; items: ContextHelpItem[] }
> = {
  table: {
    heading: 'Ayuda rápida · Mesa 3D',
    summary:
      'Gira la ruleta americana tridimensional en tiempo real con trayectoria guiada por Python y coloca apuestas reales de casino.',
    items: [
      {
        title: 'Control de cámara 3D',
        desc: 'Arrastra con el ratón para orbitar, usa la rueda para hacer zoom y cambia entre Mesa, Rueda, Cenital y Seguir Bola arriba a la izquierda.',
      },
      {
        title: 'Colocar apuestas internas y externas',
        desc: 'Elige una ficha ($1–$500), selecciona el modo interno (Pleno, Caballo, Calle, Cuadro, Seisena o Cesta 0-00-1-2-3) y haz clic sobre el paño verde.',
      },
      {
        title: 'Modo inspección libre y muestreo rápido',
        desc: 'Pulsa "Ocultar Controles" para admirar la rueda completa, o usa "+50 Muestra" para acumular 50 giros instantáneos en Python sin apostar.',
      },
    ],
  },
  analytics: {
    heading: 'Ayuda rápida · Analítica Python',
    summary:
      'Diagnóstico estadístico automático sobre todos los giros guardados en la sesión activa de SQLite.',
    items: [
      {
        title: 'Prueba Chi-cuadrado (χ²) y p-valor',
        desc: 'Si p < 0.05 con ≥ 190 giros, existe desviación estadísticamente sospechosa respecto a una rueda justa (1/38 = 2.63% por casilla).',
      },
      {
        title: 'Mapa de Calor Radial',
        desc: 'Muestra los 38 números en su secuencia física real de Las Vegas. Pasa el cursor sobre cualquier casilla para ver conteo y Z-score.',
      },
      {
        title: 'Distancia consecutiva y Octantes',
        desc: 'Los 8 octantes coinciden con los 8 diamantes deflectores; el histograma de distancia entre giros t y t+1 ayuda a detectar patrones cíclicos.',
      },
    ],
  },
  simulator: {
    heading: 'Ayuda rápida · Simulador',
    summary:
      'Ejecuta experimentos masivos directamente en Python 3.11 para comprobar probabilidades y auditar sistemas de progresión.',
    items: [
      {
        title: 'Simulador Monte Carlo',
        desc: 'Simula hasta 250,000 giros y grafica la convergencia del RTP empírico hacia el 94.74% teórico (o 92.11% en la Cesta y 97.37% con Surrender).',
      },
      {
        title: 'Probador de Estrategias (Backtester)',
        desc: 'Compara Martingala, Paroli, Fibonacci, D’Alembert, Labouchère, James Bond y Apuesta Plana sobre exactamente las mismas secuencias de giros.',
      },
      {
        title: 'Inspección y exportación',
        desc: 'Haz clic en cualquier fila de la tabla de estrategias para ver 5 trayectorias muestrales de banca y exporta el historial en CSV.',
      },
    ],
  },
  admin: {
    heading: 'Ayuda rápida · Administración',
    summary:
      'Control interno completo de motores Python, física rotacional, sesgos mecánicos, límites de mesa y sesiones SQLite.',
    items: [
      {
        title: 'Motores y semillas reproducibles',
        desc: 'Alterna entre Motor Físico 3D, CSPRNG (secrets), Mersenne Twister y LCG 32-bit. Siempre pulsa "Guardar Cambios" para aplicar.',
      },
      {
        title: 'Sesgo mecánico e Inclinación (Tilt)',
        desc: 'Al sesgar casillas o inclinar la rueda, verás las casillas resaltadas y la rueda inclinada físicamente en la vista Mesa 3D.',
      },
      {
        title: 'Sesiones aisladas en SQLite',
        desc: 'Crea sesiones separadas por experimento (p. ej. "Control Justo" vs. "Sesgo Sector 00") para mantener analíticas independientes.',
      },
    ],
  },
};

interface ContextHelpDrawerProps {
  open: boolean;
  currentView: Exclude<AppSectionId, 'guide'>;
  onClose: () => void;
  onOpenFullGuide: () => void;
  onStartTour: () => void;
}

/** Slide-over contextual help panel (solid surface, zero backdrop-filter over WebGL). */
export const ContextHelpDrawer: React.FC<ContextHelpDrawerProps> = ({
  open,
  currentView,
  onClose,
  onOpenFullGuide,
  onStartTour,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const content = CONTEXT_HELP_BY_VIEW[currentView];

  return (
    <div className="fixed top-12 md:top-14 bottom-14 md:bottom-0 right-0 z-40 w-full max-w-sm bg-[#11171E] border-l border-white/12 shadow-2xl flex flex-col">
      <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/10 bg-[#141A21]">
        <div className="flex items-center gap-2 min-w-0">
          <HelpCircle className="w-4 h-4 text-[#C9A24D] shrink-0" />
          <h2 className="text-sm font-semibold text-[#F5EFE2] truncate">{content.heading}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 -mr-1 rounded text-slate-400 hover:text-white"
          aria-label="Cerrar panel de ayuda"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4">
        <p className="text-xs text-slate-300 leading-relaxed">{content.summary}</p>

        <div className="space-y-3">
          {content.items.map((item, idx) => (
            <div
              key={item.title}
              className="rounded-lg bg-[#0B0F13] border border-white/8 p-3.5"
            >
              <div className="text-xs font-semibold text-[#DFC07A]">
                0{idx + 1}. {item.title}
              </div>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="p-4 border-t border-white/10 bg-[#141A21] space-y-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            onStartTour();
          }}
          className="w-full min-h-[42px] flex items-center justify-center gap-2 py-2 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold transition-colors"
        >
          <Compass className="w-3.5 h-3.5" />
          Iniciar Recorrido Guiado (6 pasos)
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenFullGuide();
          }}
          className="w-full min-h-[42px] flex items-center justify-center gap-2 py-2 rounded-lg bg-[#0B0F13] border border-white/12 text-xs font-medium text-slate-200 hover:border-[#C9A24D]/60 transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5" />
          Abrir Guía Interactiva Completa
        </button>
      </div>
    </div>
  );
};

export interface TourStep {
  id: number;
  targetTab: AppSectionId;
  title: string;
  locationLabel: string;
  description: string;
  actionHint: string;
}

export const GUIDED_TOUR_STEPS: TourStep[] = [
  {
    id: 1,
    targetTab: 'table',
    title: 'Escena 3D y Control de Cámaras',
    locationLabel: 'Mesa 3D · Barra superior izquierda',
    description:
      'Esta es la ruleta americana real en 3D con sus 38 casillas en el orden físico de Las Vegas. Puedes arrastrar para rotar, hacer zoom o cambiar entre las vistas Mesa, Rueda, Cenital y Seguir Bola.',
    actionHint: 'Prueba cambiar la cámara a "Cenital" o pulsar "Ocultar Controles" para inspeccionar la rueda.',
  },
  {
    id: 2,
    targetTab: 'table',
    title: 'Paño de Apuestas y Motor de Giro Python',
    locationLabel: 'Mesa 3D · Dock inferior',
    description:
      'Selecciona una ficha ($1–$500), elige modo de apuesta interna (Pleno, Caballo, Calle, Cuadro, Seisena o Cesta 0-00-1-2-3) o haz clic en apuestas externas. Al pulsar "Girar Rueda", Python calcula la cinemática real y la bola 3D cae en el bolsillo exacto.',
    actionHint: 'Coloca una ficha en Rojo o en un Pleno y pulsa "Girar Rueda" (o "+50 Muestra" para generar datos rápido).',
  },
  {
    id: 3,
    targetTab: 'analytics',
    title: 'Pruebas Estadísticas y Mapa de Calor Radial',
    locationLabel: 'Analítica · Laboratorio Python',
    description:
      'Python analiza todos los giros de tu sesión con Chi-cuadrado (χ²), Entropía de Shannon, prueba de rachas Wald-Wolfowitz y el Mapa de Calor Radial sobre el orden físico real de la rueda.',
    actionHint: 'Usa "+100 Giros de Muestreo" o "+500 Giros" y pasa el cursor por el mapa radial para ver el Z-score de cada casilla.',
  },
  {
    id: 4,
    targetTab: 'simulator',
    title: 'Monte Carlo Masivo y Probador de Estrategias',
    locationLabel: 'Simulador · Dos módulos en Python',
    description:
      'Lanza hasta 250,000 giros Monte Carlo para ver la convergencia hacia el 94.74% de RTP teórico, o cambia a "Probador de Estrategias" para auditar Martingala, Fibonacci, Paroli, D’Alembert, Labouchère y James Bond bajo límites reales.',
    actionHint: 'Prueba comparar la Cesta (7.89% de ventaja) contra Rojo con Surrender (2.63%) o corre un backtest comparativo.',
  },
  {
    id: 5,
    targetTab: 'admin',
    title: 'Administración Interna, Física y Sesgos',
    locationLabel: 'Administración · Calibración y SQLite',
    description:
      'Cambia el motor activo (Físico 3D, CSPRNG, Mersenne Twister o LCG), ajusta fricción o inclinación mecánica (Tilt), inyecta sesgos en casillas o sectores y administra tus sesiones SQLite.',
    actionHint: 'Recuerda pulsar "Guardar Cambios" arriba a la derecha tras modificar motor, física o sesgos.',
  },
  {
    id: 6,
    targetTab: 'guide',
    title: 'Exportación y Centro de Referencia',
    locationLabel: 'Barra superior · Exportar Datos y Guía',
    description:
      'Desde "Exportar Datos" puedes descargar giros y experimentos en CSV o JSON para analizarlos en Excel o Python externo. En esta pestaña "Guía" tienes la calculadora de pagos, glosario y experimentos guiados siempre disponibles.',
    actionHint: 'Ya conoces todo el laboratorio. ¡Puedes reiniciar este recorrido en cualquier momento!',
  },
];

interface GuidedTourBarProps {
  stepIndex: number | null;
  onStepChange: (nextIndex: number) => void;
  onClose: () => void;
}

/** Compact non-blocking interactive walkthrough bar anchored cleanly in top-right below header. */
export const GuidedTourBar: React.FC<GuidedTourBarProps> = ({
  stepIndex,
  onStepChange,
  onClose,
}) => {
  if (stepIndex === null) return null;
  const step = GUIDED_TOUR_STEPS[stepIndex];
  if (!step) return null;
  const total = GUIDED_TOUR_STEPS.length;

  return (
    <div
      role="region"
      aria-label="Recorrido guiado interactivo"
      className="fixed bottom-16 md:bottom-5 left-3 right-3 sm:left-auto sm:right-5 sm:w-[420px] z-50 rounded-xl bg-[#11171E] border border-[#C9A24D]/65 shadow-2xl overflow-hidden"
    >
      {/* Top Progress Strip */}
      <div className="h-1 bg-white/10">
        <div
          className="h-full bg-[#C9A24D] transition-all duration-200"
          style={{ width: `${((stepIndex + 1) / total) * 100}%` }}
        />
      </div>

      <div className="p-3.5 sm:p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-mono tabular-nums text-[#DFC07A]">
              Paso {stepIndex + 1} de {total} · {step.locationLabel}
            </div>
            <h3 className="mt-0.5 text-sm font-semibold text-white">{step.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 -mr-1 rounded text-slate-400 hover:text-white shrink-0"
            aria-label="Salir del recorrido"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{step.description}</p>

        <div className="rounded-lg bg-[#0B0F13] border border-white/8 px-3 py-2 text-[11px] text-emerald-300/90">
          {step.actionHint}
        </div>

        <div className="pt-1 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => onStepChange(stepIndex - 1)}
            className="min-h-[40px] sm:min-h-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A222B] border border-white/10 text-xs font-medium text-slate-200 hover:border-white/25 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Anterior
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] sm:min-h-0 text-xs text-slate-400 hover:text-slate-200 px-2 py-1"
          >
            Cerrar
          </button>

          {stepIndex < total - 1 ? (
            <button
              type="button"
              onClick={() => onStepChange(stepIndex + 1)}
              className="min-h-[40px] sm:min-h-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
            >
              Siguiente
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] sm:min-h-0 px-4 py-1.5 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
            >
              Finalizar
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
