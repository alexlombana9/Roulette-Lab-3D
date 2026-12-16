import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Compass,
  Search,
} from 'lucide-react';
import type { AppSectionId } from './HelpTooltip';
import { soundEngine } from '../utils/sound';

interface GuideViewProps {
  onNavigate: (tab: AppSectionId) => void;
  onStartTour: () => void;
}

type GuideCategory =
  | 'all'
  | 'table'
  | 'analytics'
  | 'simulator'
  | 'admin';

interface GuideTopic {
  id: string;
  category: Exclude<GuideCategory, 'all'>;
  categoryLabel: string;
  title: string;
  summary: string;
  steps: string[];
  targetTab: AppSectionId;
  actionLabel: string;
}

const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: 'camera-3d',
    category: 'table',
    categoryLabel: 'Mesa 3D',
    title: 'Navegación de la Escena 3D y Cámaras',
    summary:
      'Controla libremente el ángulo de observación de la ruleta americana y el modo inspección sin paneles.',
    steps: [
      'Arrastra con clic izquierdo sobre la mesa para orbitar 360° y usa la rueda del ratón para acercar o alejar.',
      'Alterna entre 4 cámaras suaves arriba a la izquierda: Mesa, Rueda (acercamiento), Cenital (vista técnica superior) y Seguir Bola.',
      'Pulsa "Ocultar Controles" sobre el tapete verde para despejar toda la pantalla y admirar la física del giro.',
    ],
    targetTab: 'table',
    actionLabel: 'Ir a Mesa 3D',
  },
  {
    id: 'betting-felt',
    category: 'table',
    categoryLabel: 'Mesa 3D',
    title: 'Cómo Colocar Apuestas Internas y Externas',
    summary:
      'El paño soporta todas las jugadas oficiales de Las Vegas, incluida la apuesta Cesta de 5 números.',
    steps: [
      'Elige una denominación de ficha abajo ($1, $5, $25, $100 o $500).',
      'Para jugadas internas, selecciona primero el modo encima del tablero verde: Pleno (35:1), Caballo (17:1), Calle (11:1), Cuadro (8:1), Seisena (5:1) o pulsa directamente Cesta 0-00-1-2-3 (6:1).',
      'Usa Deshacer, Limpiar, 2x, Repetir o "+50 Muestra" para acumular giros rápidos sin apostar.',
    ],
    targetTab: 'table',
    actionLabel: 'Probar en Mesa 3D',
  },
  {
    id: 'chi-entropy',
    category: 'analytics',
    categoryLabel: 'Analítica Python',
    title: 'Interpretación de Chi-cuadrado (χ²), Entropía y Rachas',
    summary:
      'Cómo diagnosticar científicamente si una secuencia proviene de una rueda justa o presenta sesgo.',
    steps: [
      'Acumula al menos 190–500 giros (puedes usar "+100" o "+500 Giros de Muestreo" en la vista Analítica).',
      'Revisa el p-valor de Chi-cuadrado (df = 37): p ≥ 0.05 es compatible con una rueda justa; p < 0.05 indica desviación sospechosa y p < 0.01 señala sesgo fuerte.',
      'Verifica la Entropía de Shannon (máximo 5.248 bits) y la Prueba de Rachas Wald-Wolfowitz para confirmar independencia entre giros consecutivos.',
    ],
    targetTab: 'analytics',
    actionLabel: 'Abrir Analítica',
  },
  {
    id: 'radial-heatmap',
    category: 'analytics',
    categoryLabel: 'Analítica Python',
    title: 'Mapa de Calor Radial, 8 Octantes y Firma del Crupier',
    summary:
      'Herramientas espaciales basadas en el orden físico exacto de las 38 casillas americanas.',
    steps: [
      'El Mapa de Calor Radial organiza los números igual que en el rotor real (0, 28, 9, 26... 00, 27...). Pasa el cursor para leer el Z-score de cada bolsillo.',
      'Los 8 Octantes agrupan la rueda según los 8 diamantes deflectores para descubrir sectores calientes.',
      'El histograma de "Distancia entre Giros Consecutivos" mide cuántos bolsillos separan el giro t del giro t+1 para investigar patrones repetitivos.',
    ],
    targetTab: 'analytics',
    actionLabel: 'Ver Mapa Radial',
  },
  {
    id: 'monte-carlo',
    category: 'simulator',
    categoryLabel: 'Simulador',
    title: 'Simulador Masivo Monte Carlo (Ley de los Grandes Números)',
    summary:
      'Ejecuta entre 1,000 y 250,000 giros en milisegundos dentro de Python 3.11.',
    steps: [
      'Elige número de giros, motor (CSPRNG, Mersenne Twister, LCG o Físico), semilla y apuesta de referencia.',
      'Compara la curva azul de RTP empírico frente a la línea punteada dorada de RTP teórico (94.74% estándar, 92.11% en Cesta o 97.37% con Surrender).',
      'Activa "Aplicar sesgo mecánico configurado en Admin" para medir cuánto mejora o empeora el retorno bajo una rueda alterada.',
    ],
    targetTab: 'simulator',
    actionLabel: 'Ir al Simulador',
  },
  {
    id: 'backtester',
    category: 'simulator',
    categoryLabel: 'Simulador',
    title: 'Probador Comparativo de 7 Estrategias',
    summary:
      'Audita Martingala, Paroli, Fibonacci, D’Alembert, Labouchère, James Bond y Apuesta Plana con reglas reales.',
    steps: [
      'Activa las estrategias que deseas enfrentar; todas se evalúan exactamente sobre las mismas secuencias de giros en Python.',
      'Configura capital inicial, apuesta base, giros por sesión, número de sesiones (1–120), meta de ganancia y tope máximo de mesa.',
      'Haz clic en cualquier fila de resultados para graficar 5 trayectorias de banca y revisar su tasa de quiebra (%) y Drawdown máximo.',
    ],
    targetTab: 'simulator',
    actionLabel: 'Abrir Backtester',
  },
  {
    id: 'engines-physics',
    category: 'admin',
    categoryLabel: 'Administración',
    title: 'Motores Python, Semillas y Calibración Física',
    summary:
      'Control interno del generador de números, cinemática rotacional y regla Surrender.',
    steps: [
      'Elige entre Motor Físico 3D, CSPRNG (secrets), Mersenne Twister (reproducible por semilla) o LCG 32-bit.',
      'Ajusta velocidad de rotor/bola, fricción, dispersión de deflectores e Inclinación Mecánica (Tilt) hacia un bolsillo específico.',
      'Activa la regla Surrender de Atlantic City para reducir la ventaja de la casa en suertes sencillas de 5.26% a 2.63%, y pulsa "Guardar Cambios".',
    ],
    targetTab: 'admin',
    actionLabel: 'Ir a Administración',
  },
  {
    id: 'bias-sessions',
    category: 'admin',
    categoryLabel: 'Administración',
    title: 'Inyector de Sesgos, Sesiones SQLite y Exportación',
    summary:
      'Crea experimentos aislados con sesgos controlados y descarga bases limpias en CSV o JSON.',
    steps: [
      'Selecciona un multiplicador de peso (0.5x a 4.0x) y haz clic sobre cualquier casilla del inyector, o usa "Sesgar Sector 0 / 00".',
      'Crea una nueva sesión etiquetada en SQLite para aislar los datos de cada experimento sin mezclar historiales.',
      'Usa "Exportar Datos" en la barra superior para bajar tus giros o experimentos en CSV o JSON.',
    ],
    targetTab: 'admin',
    actionLabel: 'Configurar Sesgos',
  },
];

interface PayoutSpec {
  id: string;
  name: string;
  example: string;
  covered: number;
  ratio: number;
  surrenderHalfOnZero?: boolean;
  note: string;
}

const PAYOUT_SPECS: PayoutSpec[] = [
  {
    id: 'straight',
    name: 'Pleno (Straight)',
    example: 'Ej. 17 o 00',
    covered: 1,
    ratio: 35,
    note: 'Máximo pago individual; alta varianza.',
  },
  {
    id: 'split',
    name: 'Caballo (Split)',
    example: 'Ej. 17 / 20',
    covered: 2,
    ratio: 17,
    note: 'Dos números contiguos en el tapete.',
  },
  {
    id: 'street',
    name: 'Calle (Street)',
    example: 'Ej. 1 - 2 - 3',
    covered: 3,
    ratio: 11,
    note: 'Fila completa de tres números.',
  },
  {
    id: 'corner',
    name: 'Cuadro (Corner)',
    example: 'Ej. 1-2-4-5',
    covered: 4,
    ratio: 8,
    note: 'Bloque cuadrado de cuatro números.',
  },
  {
    id: 'basket',
    name: 'Cesta (Top Line)',
    example: '0, 00, 1, 2, 3',
    covered: 5,
    ratio: 6,
    note: 'Exclusiva de ruleta americana; mayor ventaja de la casa (7.89%).',
  },
  {
    id: 'sixline',
    name: 'Seisena (Six Line)',
    example: 'Ej. 13 – 18',
    covered: 6,
    ratio: 5,
    note: 'Dos calles adyacentes (6 números).',
  },
  {
    id: 'dozen',
    name: 'Docena / Columna',
    example: '1ª 12 o Col 2',
    covered: 12,
    ratio: 2,
    note: 'Cubre casi un tercio de los números (31.58%).',
  },
  {
    id: 'even',
    name: 'Suertes Sencillas (Estándar)',
    example: 'Rojo/Negro, Par/Impar',
    covered: 18,
    ratio: 1,
    note: '0 y 00 hacen perder el 100% de la apuesta.',
  },
  {
    id: 'even_surrender',
    name: 'Suertes Sencillas (Con Surrender)',
    example: 'Regla Atlantic City',
    covered: 18,
    ratio: 1,
    surrenderHalfOnZero: true,
    note: 'Si cae 0 o 00, el casino devuelve el 50% (ventaja baja a 2.63%).',
  },
];

const RESEARCH_RECIPES: Array<{
  title: string;
  goal: string;
  steps: string[];
  targetTab: AppSectionId;
  cta: string;
}> = [
  {
    title: 'Experimento 1: Detectar una rueda sesgada con Chi-cuadrado',
    goal: 'Medir cuántos giros necesita la estadística para descubrir un defecto mecánico real.',
    steps: [
      'En Administración, crea una sesión nueva llamada "Sesgo Sector 00", pulsa "Sesgar Sector 00" (o sube Inclinación al 30%) y guarda.',
      'Regresa a Mesa 3D para verificar las casillas resaltadas en ámbar sobre el aro giratorio.',
      'Abre Analítica y pulsa "+100 Giros de Muestreo" repetidamente hasta ver p < 0.05 y el sector iluminado en el Mapa Radial.',
    ],
    targetTab: 'admin',
    cta: 'Configurar en Administración',
  },
  {
    title: 'Experimento 2: Comprobar el límite real de la Martingala',
    goal: 'Observar por qué doblar apuestas falla frente a rachas negativas y topes de mesa.',
    steps: [
      'En Simulador → Probador de Estrategias, selecciona Martingala, Fibonacci, Paroli y Apuesta Plana.',
      'Prueba capital $1,000, apuesta base $10, 250 giros, 40 sesiones y tope de mesa $500.',
      'Compara Tasa de Quiebra (%), Drawdown máximo y ROI sobre apostado en la tabla comparativa.',
    ],
    targetTab: 'simulator',
    cta: 'Probar en Simulador',
  },
  {
    title: 'Experimento 3: Cesta (7.89%) vs. Regla Surrender (2.63%)',
    goal: 'Visualizar la Ley de los Grandes Números en 100,000 giros.',
    steps: [
      'En Simulador → Monte Carlo, corre 100,000 giros con "Cesta 0-00-1-2-3" y observa el RTP converger a ~92.11%.',
      'Luego selecciona "Rojo 1:1", marca "Activar regla Surrender" y repite: el RTP convergerá a ~97.37%.',
      'Exporta el historial de experimentos en CSV para documentar la diferencia.',
    ],
    targetTab: 'simulator',
    cta: 'Ejecutar Monte Carlo',
  },
];

const CHECKLIST_ITEMS = [
  { id: 'spin_3d', label: 'Realizar un giro real en la Mesa 3D con apuestas en el tapete' },
  { id: 'cameras', label: 'Probar las 4 vistas de cámara (Mesa, Rueda, Cenital, Seguir Bola)' },
  { id: 'chi2', label: 'Acumular ≥ 100 giros y auditar el p-valor de Chi-cuadrado en Analítica' },
  { id: 'mc', label: 'Ejecutar una simulación Monte Carlo de al menos 25,000 giros en Python' },
  { id: 'bt', label: 'Comparar estrategias en el Backtester bajo un tope de mesa realista' },
  { id: 'bias', label: 'Inyectar un sesgo mecánico o inclinación en Administración y verlo en 3D' },
  { id: 'export', label: 'Exportar un archivo CSV o JSON de tu sesión desde "Exportar Datos"' },
];

const CHECKLIST_STORAGE_KEY = 'roulette_lab_guide_checklist_v1';

export const GuideView: React.FC<GuideViewProps> = ({ onNavigate, onStartTour }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GuideCategory>('all');
  const [sampleWager, setSampleWager] = useState<number>(25);
  const [selectedBetId, setSelectedBetId] = useState<string>('straight');
  const [checkedIds, setCheckedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checkedIds));
    } catch {
      // ignore storage errors
    }
  }, [checkedIds]);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const exists = prev.includes(id);
      soundEngine.playToggle(!exists);
      return exists ? prev.filter((x) => x !== id) : [...prev, id];
    });
  };

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GUIDE_TOPICS.filter((t) => {
      if (category !== 'all' && t.category !== category) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.steps.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [query, category]);

  const activeSpec = PAYOUT_SPECS.find((p) => p.id === selectedBetId) || PAYOUT_SPECS[0];
  const probPct = (activeSpec.covered / 38) * 100;
  const winProfit = sampleWager * activeSpec.ratio;
  const grossReturn = sampleWager * (activeSpec.ratio + 1);
  const expectedRtpPct = activeSpec.surrenderHalfOnZero
    ? ((activeSpec.covered * (activeSpec.ratio + 1) + 2 * 0.5) / 38) * 100
    : ((activeSpec.covered * (activeSpec.ratio + 1)) / 38) * 100;
  const houseEdgePct = 100 - expectedRtpPct;

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-6 sm:space-y-8">
      {/* Header Row with Interactive Tour Launcher */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/8 pb-4 sm:pb-5">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold text-[#F5EFE2] tracking-wide">
            Guía Interactiva del Laboratorio
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-400">
            Manual dinámico de navegación, calculadora de probabilidades de ruleta americana y experimentos paso a paso
          </p>
        </div>

        <button
          type="button"
          onClick={onStartTour}
          className="w-full sm:w-auto min-h-[44px] sm:min-h-0 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
        >
          <Compass className="w-4 h-4" />
          Iniciar Recorrido Guiado (6 pasos)
        </button>
      </div>

      {/* Interactive Payout & Probability Calculator + Progress Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch">
        {/* Live American Roulette Payout & Odds Calculator */}
        <div className="lg:col-span-7 rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Calculadora Interactiva de Pagos y Probabilidades (38 casillas)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Selecciona cualquier tipo de apuesta y ajusta el monto para ver la matemática exacta del casino
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="guide-wager" className="text-xs text-slate-400">
                Apuesta ($)
              </label>
              <input
                id="guide-wager"
                type="number"
                min={1}
                max={100000}
                value={sampleWager}
                onChange={(e) => setSampleWager(Math.max(1, Number(e.target.value) || 1))}
                className="w-24 min-h-[40px] sm:min-h-0 rounded-lg bg-[#0B0F13] border border-white/12 px-2.5 py-1.5 font-mono tabular-nums text-sm sm:text-xs text-white focus:outline-none focus:border-[#C9A24D]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {PAYOUT_SPECS.map((spec) => {
              const active = spec.id === activeSpec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => {
                    if (selectedBetId !== spec.id) soundEngine.playTabSwitch();
                    setSelectedBetId(spec.id);
                  }}
                  className={`min-h-[48px] p-2.5 rounded-lg border text-left transition-colors ${
                    active
                      ? 'bg-[#C9A24D]/15 border-[#C9A24D] text-[#F5EFE2]'
                      : 'bg-[#0B0F13] border-white/8 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="text-xs font-semibold truncate">{spec.name}</div>
                  <div className="mt-0.5 font-mono tabular-nums text-[11px] text-slate-400">
                    {spec.ratio}:1 · {spec.covered}/38
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-lg bg-[#0B0F13] border border-white/8 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#DFC07A]">
                {activeSpec.name} — {activeSpec.example}
              </span>
              <span className="text-xs text-slate-400">{activeSpec.note}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/8 font-mono tabular-nums">
              <div>
                <div className="text-[11px] font-sans text-slate-400">Probabilidad de acierto</div>
                <div className="text-base font-bold text-white mt-0.5">
                  {probPct.toFixed(2)}%
                </div>
                <div className="text-[10px] text-slate-500">{activeSpec.covered} de 38 casillas</div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-400">Ganancia neta</div>
                <div className="text-base font-bold text-emerald-400 mt-0.5">
                  +${winProfit.toLocaleString()}
                </div>
                <div className="text-[10px] text-slate-500">
                  Retorno total ${grossReturn.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-400">RTP Teórico</div>
                <div className="text-base font-bold text-slate-100 mt-0.5">
                  {expectedRtpPct.toFixed(2)}%
                </div>
                <div className="text-[10px] text-slate-500">Esperanza a largo plazo</div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-400">Ventaja de la casa</div>
                <div
                  className={`text-base font-bold mt-0.5 ${
                    houseEdgePct > 6
                      ? 'text-rose-400'
                      : houseEdgePct < 3
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                  }`}
                >
                  {houseEdgePct.toFixed(2)}%
                </div>
                <div className="text-[10px] text-slate-500">
                  -${((sampleWager * houseEdgePct) / 100).toFixed(2)} por giro
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Researcher Progress Checklist */}
        <div className="lg:col-span-5 rounded-xl bg-[#141A21] border border-white/8 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Ruta de Práctica del Investigador
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Marca cada hito conforme dominas las funciones del laboratorio
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-[#DFC07A]">
                {checkedIds.length}/{CHECKLIST_ITEMS.length}
              </span>
            </div>

            <div className="h-1.5 rounded-full bg-white/8 overflow-hidden mb-4">
              <div
                className="h-full bg-[#C9A24D] transition-all duration-200"
                style={{ width: `${(checkedIds.length / CHECKLIST_ITEMS.length) * 100}%` }}
              />
            </div>

            <div className="space-y-2">
              {CHECKLIST_ITEMS.map((item) => {
                const done = checkedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleCheck(item.id)}
                    className={`w-full min-h-[44px] flex items-start gap-2.5 p-2.5 rounded-lg border text-left text-xs transition-colors ${
                      done
                        ? 'bg-emerald-950/30 border-emerald-500/30 text-slate-300'
                        : 'bg-[#0B0F13] border-white/8 text-slate-200 hover:border-white/20'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                        done
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'border-white/25'
                      }`}
                    >
                      {done && <Check className="w-3 h-3" />}
                    </span>
                    <span className={done ? 'line-through text-slate-400' : ''}>
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {checkedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setCheckedIds([])}
              className="mt-3 text-xs text-slate-400 hover:text-slate-200 self-end"
            >
              Reiniciar lista
            </button>
          )}
        </div>
      </div>

      {/* Searchable & Filterable Documentation Topics */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex items-center gap-1 p-1 rounded-lg bg-[#141A21] border border-white/10 overflow-x-auto w-full sm:w-auto">
            {(
              [
                { id: 'all', label: 'Todos los módulos' },
                { id: 'table', label: 'Mesa 3D' },
                { id: 'analytics', label: 'Analítica' },
                { id: 'simulator', label: 'Simulador' },
                { id: 'admin', label: 'Administración' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (category !== tab.id) soundEngine.playTabSwitch();
                  setCategory(tab.id);
                }}
                className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  category === tab.id
                    ? 'bg-[#C9A24D] text-[#0B0F13] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Buscar tema (ej. Chi-cuadrado, Surrender)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full min-h-[42px] sm:min-h-0 rounded-lg bg-[#141A21] border border-white/12 pl-9 pr-3 py-2 text-sm sm:text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#C9A24D]"
            />
          </div>
        </div>

        {filteredTopics.length === 0 ? (
          <div className="rounded-xl bg-[#141A21] border border-white/8 p-8 text-center text-xs text-slate-400">
            No se encontraron temas que coincidan con &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredTopics.map((topic) => (
              <article
                key={topic.id}
                className="rounded-xl bg-[#141A21] border border-white/8 p-5 flex flex-col justify-between space-y-4"
              >
                <div>
                  <div className="text-[11px] font-mono text-[#DFC07A]">
                    {topic.categoryLabel}
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-white">
                    {topic.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">{topic.summary}</p>
                  <ol className="mt-3 space-y-2 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
                    {topic.steps.map((st, idx) => (
                      <li key={idx}>{st}</li>
                    ))}
                  </ol>
                </div>

                <div className="pt-3 border-t border-white/8">
                  <button
                    type="button"
                    onClick={() => onNavigate(topic.targetTab)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DFC07A] hover:text-[#F5E6C4] transition-colors"
                  >
                    {topic.actionLabel}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* 3 Guided Research Recipes */}
      <div className="space-y-4">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[#F5EFE2]">
            Experimentos Guiados Recomendados
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Prácticas paso a paso para poner a prueba algoritmos, sesgos físicos y esperanza matemática
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {RESEARCH_RECIPES.map((rec) => (
            <div
              key={rec.title}
              className="rounded-xl bg-[#141A21] border border-white/8 p-5 flex flex-col justify-between space-y-4"
            >
              <div>
                <h3 className="text-sm font-semibold text-white">{rec.title}</h3>
                <p className="mt-1 text-xs text-slate-400">{rec.goal}</p>
                <ol className="mt-3 space-y-2 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
                  {rec.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(rec.targetTab)}
                className="w-full min-h-[42px] sm:min-h-0 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0B0F13] border border-white/12 text-xs font-semibold text-[#DFC07A] hover:border-[#C9A24D]/60 transition-colors"
              >
                {rec.cta}
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Project Credits Footer */}
      <footer className="rounded-xl bg-[#141A21] border border-[#C9A24D]/25 px-6 py-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#DFC07A]">
            Desarrollador Principal
          </div>
          <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-semibold text-[#F5EFE2]">
            Sebastian Alexander Pava Lombana
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Ingeniero de Sistemas y Desarrollador de Software FullStack
          </p>
        </div>
        <div className="text-xs text-slate-400 text-left sm:text-right">
          <div className="text-slate-300 font-medium">Roulette Lab 3D</div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            Arquitectura FullStack · Python 3.11 · Three.js · React
          </div>
        </div>
      </footer>
    </div>
  );
};
