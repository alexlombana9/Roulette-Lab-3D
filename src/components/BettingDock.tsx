import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FastForward,
  Play,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import { getPocketColor, type BetType, type PlacedBet, type SpinRecord } from '../types/roulette';
import { soundEngine } from '../utils/sound';
import { HelpTip } from './HelpTooltip';

interface BettingDockProps {
  bankroll: number;
  tableMin: number;
  tableMax: number;
  bets: PlacedBet[];
  lastBets: PlacedBet[];
  spinning: boolean;
  recentSpins: SpinRecord[];
  lastResult: SpinRecord | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onAddBet: (bet: Omit<PlacedBet, 'id'>) => void;
  onUndoBet: () => void;
  onClearBets: () => void;
  onDoubleBets: () => void;
  onRepeatBets: () => void;
  onSpin: () => void;
  onQuickSpins: (count: number) => void;
}

const CHIPS = [1, 5, 25, 100, 500] as const;

const CHIP_STYLES: Record<number, string> = {
  1: 'bg-slate-200 text-slate-950 border-slate-400',
  5: 'bg-[#B91C1C] text-white border-red-300',
  25: 'bg-[#059669] text-white border-emerald-300',
  100: 'bg-[#171C24] text-[#DFC07A] border-[#C9A24D]',
  500: 'bg-[#5B21B6] text-white border-purple-300',
};

// Standard American felt 3 rows x 12 columns:
// Row 0 (top): 3, 6, 9, ..., 36 (Column 3)
// Row 1 (mid): 2, 5, 8, ..., 35 (Column 2)
// Row 2 (bot): 1, 4, 7, ..., 34 (Column 1)
const FELT_ROWS: number[][] = [
  Array.from({ length: 12 }, (_, i) => (i + 1) * 3),
  Array.from({ length: 12 }, (_, i) => i * 3 + 2),
  Array.from({ length: 12 }, (_, i) => i * 3 + 1),
];

type InsideMode = 'straight' | 'split_h' | 'street' | 'corner' | 'sixline';

const INSIDE_MODES: Array<{ id: InsideMode; label: string; payout: string }> = [
  { id: 'straight', label: 'Pleno', payout: '35:1' },
  { id: 'split_h', label: 'Caballo', payout: '17:1' },
  { id: 'street', label: 'Calle', payout: '11:1' },
  { id: 'corner', label: 'Cuadro', payout: '8:1' },
  { id: 'sixline', label: 'Seisena', payout: '5:1' },
];

export const BettingDock: React.FC<BettingDockProps> = ({
  bankroll,
  tableMin,
  tableMax,
  bets,
  lastBets,
  spinning,
  recentSpins,
  lastResult,
  collapsed,
  onToggleCollapse,
  onAddBet,
  onUndoBet,
  onClearBets,
  onDoubleBets,
  onRepeatBets,
  onSpin,
  onQuickSpins,
}) => {
  const [selectedChip, setSelectedChip] = useState<number>(25);
  const [insideMode, setInsideMode] = useState<InsideMode>('straight');

  const totalWagered = useMemo(
    () => bets.reduce((acc, b) => acc + b.amount, 0),
    [bets],
  );

  // Aggregate bet amounts & chip stack depth by key for visual chip badges and polyphonic stacking audio
  const { betAmountByKey, stackDepthByKey } = useMemo(() => {
    const amounts: Record<string, number> = {};
    const depths: Record<string, number> = {};
    for (const b of bets) {
      const key = b.selection
        ? `${b.type}:${b.selection}`
        : `${b.type}:${(b.numbers || []).join(',')}`;
      amounts[key] = (amounts[key] || 0) + b.amount;
      depths[key] = (depths[key] || 0) + Math.max(1, Math.min(5, Math.ceil(b.amount / 25)));
    }
    return { betAmountByKey: amounts, stackDepthByKey: depths };
  }, [bets]);

  const placeTypedBet = (
    type: BetType,
    label: string,
    opts: { selection?: string; numbers?: string[] },
  ) => {
    if (spinning) return;
    const chip = Math.max(tableMin, Math.min(tableMax, selectedChip));
    const key = opts.selection
      ? `${type}:${opts.selection}`
      : `${type}:${(opts.numbers || []).join(',')}`;
    const nextStackDepth = (stackDepthByKey[key] || 0) + 1;
    soundEngine.playChipStack(nextStackDepth, chip);
    onAddBet({
      type,
      label,
      selection: opts.selection,
      numbers: opts.numbers,
      amount: chip,
    });
  };

  const handleNumberClick = (num: number) => {
    if (insideMode === 'straight') {
      placeTypedBet('straight', `Pleno ${num}`, { numbers: [String(num)] });
      return;
    }
    const colIndex = Math.floor((num - 1) / 3); // 0..11
    if (insideMode === 'split_h') {
      // Horizontal split with adjacent column neighbor (or previous if last col)
      const neighbor = colIndex < 11 ? num + 3 : num - 3;
      const pair = [String(Math.min(num, neighbor)), String(Math.max(num, neighbor))];
      placeTypedBet('split', `Caballo ${pair.join('/')}`, { numbers: pair });
      return;
    }
    if (insideMode === 'street') {
      const base = colIndex * 3 + 1;
      const trio = [String(base), String(base + 1), String(base + 2)];
      placeTypedBet('street', `Calle ${base}-${base + 2}`, { numbers: trio });
      return;
    }
    if (insideMode === 'corner') {
      const baseCol = Math.min(10, colIndex);
      const rowMod = (num - 1) % 3; // 0->bot(1), 1->mid(2), 2->top(3)
      const lowerRow = rowMod === 2 ? 1 : rowMod; // 0 or 1
      const n1 = baseCol * 3 + lowerRow + 1;
      const quad = [String(n1), String(n1 + 1), String(n1 + 3), String(n1 + 4)];
      placeTypedBet('corner', `Cuadro ${quad.join('/')}`, { numbers: quad });
      return;
    }
    if (insideMode === 'sixline') {
      const baseCol = Math.min(10, colIndex);
      const start = baseCol * 3 + 1;
      const six = Array.from({ length: 6 }, (_, i) => String(start + i));
      placeTypedBet('sixline', `Seisena ${start}-${start + 5}`, { numbers: six });
    }
  };

  const renderChipMarker = (amount?: number) => {
    if (!amount) return null;
    return (
      <span className="pointer-events-none absolute -top-1.5 -right-1.5 z-10 min-w-[22px] h-[22px] px-1 rounded-full bg-[#C9A24D] text-[#0B0F13] border border-[#F5E6C4] font-mono tabular-nums text-[10px] font-bold flex items-center justify-center shadow">
        {amount >= 1000 ? `${(amount / 1000).toFixed(1)}k` : amount}
      </span>
    );
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center px-2 sm:px-3 pb-2 sm:pb-3">
      {/* Collapse / Expand Handle + Mobile Quick Summary & Spin Tray */}
      <div className="pointer-events-auto mb-1.5 flex flex-wrap items-center justify-center gap-2 max-w-full">
        {collapsed && (
          <div className="flex items-center gap-2.5 px-3 min-h-[42px] rounded-lg bg-[#0F141A] border border-white/12 text-xs font-mono tabular-nums">
            <span className="text-slate-200 font-semibold">
              ${bankroll.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
            {totalWagered > 0 && (
              <>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="text-[#DFC07A]">${totalWagered.toLocaleString()}</span>
              </>
            )}
            {lastResult && !spinning && (
              <>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded text-[11px] font-bold text-white ${
                    lastResult.color === 'red'
                      ? 'bg-[#B91C1C]'
                      : lastResult.color === 'black'
                        ? 'bg-[#1D242E] border border-white/20'
                        : 'bg-[#059669]'
                  }`}
                >
                  {lastResult.pocket}
                </span>
              </>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1.5 px-3.5 min-h-[42px] sm:min-h-[34px] rounded-lg sm:rounded-md bg-[#141A21] border border-white/12 text-xs font-medium text-slate-200 hover:border-[#C9A24D]/60 hover:text-[#DFC07A] transition-colors whitespace-nowrap shrink-0"
        >
          {collapsed ? <ChevronUp className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> : <ChevronDown className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
          {collapsed ? 'Mesa de Apuestas' : 'Ocultar Controles'}
        </button>

        {collapsed && (
          <button
            type="button"
            disabled={spinning}
            onClick={onSpin}
            className="flex items-center gap-1.5 px-4 min-h-[42px] sm:min-h-[34px] rounded-lg sm:rounded-md bg-[#C9A24D] text-[#0B0F13] text-xs font-bold hover:bg-[#DFC07A] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {spinning ? 'Girando...' : 'Girar Rueda'}
          </button>
        )}
      </div>

      {/* Main Dock Container — solid opaque dark surface, balanced split sheet on phones/tablets */}
      {!collapsed && (
        <div className="pointer-events-auto w-full max-w-[1180px] max-h-[48dvh] sm:max-h-[58dvh] lg:max-h-none flex flex-col overflow-hidden rounded-xl bg-[#0F141A] border border-white/10 shadow-2xl">
          {/* Top Summary & Recent Numbers Bar */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-1.5 sm:py-2.5 border-b border-white/8 bg-[#141A21]">
            <div className="flex flex-wrap items-center gap-x-3.5 sm:gap-x-5 gap-y-1 text-xs">
              <div>
                <span className="text-slate-400">Banca</span>
                <span className="ml-1.5 sm:ml-2 font-mono tabular-nums text-sm font-semibold text-[#EEF1F4]">
                  ${bankroll.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <span className="text-white/15" aria-hidden="true">·</span>
              <div>
                <span className="text-slate-400">Apuesta</span>
                <span className="ml-1.5 sm:ml-2 font-mono tabular-nums text-sm font-semibold text-[#DFC07A]">
                  ${totalWagered.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              {lastResult && !spinning && (
                <>
                  <span className="text-white/15" aria-hidden="true">·</span>
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="text-slate-400">Último</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded font-mono tabular-nums text-xs font-bold text-white ${
                        lastResult.color === 'red'
                          ? 'bg-[#B91C1C]'
                          : lastResult.color === 'black'
                            ? 'bg-[#1D242E] border border-white/20'
                            : 'bg-[#059669]'
                      }`}
                    >
                      {lastResult.pocket}
                    </span>
                    {lastResult.total_wagered > 0 && (
                      <span
                        className={`font-mono tabular-nums text-xs font-semibold ${
                          lastResult.net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {lastResult.net_profit >= 0 ? '+' : ''}
                        ${lastResult.net_profit.toFixed(2)}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Compact Casino Marquee Strip (Recent Spins) */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full sm:max-w-[420px]">
              {recentSpins.length === 0 ? (
                <span className="text-xs text-slate-500">Sin giros en esta sesión</span>
              ) : (
                recentSpins.slice(0, 14).map((sp, i) => (
                  <span
                    key={sp.id}
                    title={`Giro #${sp.spin_number} · Motor: ${sp.engine}`}
                    className={`inline-flex items-center justify-center w-6 h-6 rounded text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                      sp.color === 'red'
                        ? 'bg-[#991B1B] text-white'
                        : sp.color === 'black'
                          ? 'bg-[#1B222C] text-slate-200 border border-white/10'
                          : 'bg-[#047857] text-white'
                    } ${i === 0 ? 'ring-1 ring-[#C9A24D]' : 'opacity-85'}`}
                  >
                    {sp.pocket}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Interactive American Roulette Felt (scrolls cleanly inside sheet on compact phones) */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-4 py-2 sm:py-3 bg-[#0B2E20]">
            {/* Inside Bet Mode Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="max-w-full flex items-center gap-1 bg-[#092117] p-1 rounded-lg border border-white/10 overflow-x-auto no-scrollbar">
                {INSIDE_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (insideMode !== m.id) soundEngine.playTabSwitch();
                      setInsideMode(m.id);
                    }}
                    className={`px-2.5 min-h-[34px] sm:min-h-[28px] rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      insideMode === m.id
                        ? 'bg-[#C9A24D] text-[#0B0F13] font-semibold'
                        : 'text-emerald-100/75 hover:text-white'
                    }`}
                  >
                    {m.label} ({m.payout})
                  </button>
                ))}
                <button
                  type="button"
                  disabled={spinning}
                  onClick={() =>
                    placeTypedBet('basket', 'Cesta 0-00-1-2-3', {
                      numbers: ['0', '00', '1', '2', '3'],
                    })
                  }
                  className="relative ml-1 px-2.5 min-h-[34px] sm:min-h-[28px] rounded text-[11px] font-medium bg-[#143D2C] text-[#DFC07A] border border-[#C9A24D]/40 hover:bg-[#1A4E39] transition-colors whitespace-nowrap shrink-0"
                >
                  Cesta 0-00-1-2-3 (6:1)
                  {renderChipMarker(betAmountByKey['basket:0,00,1,2,3'])}
                </button>
              </div>

              <div className="flex items-center gap-2 text-[11px] text-emerald-100/75 font-mono tabular-nums">
                <span className="md:hidden font-sans text-emerald-200/80">Desliza el paño ↔</span>
                <span className="hidden sm:inline">Límites mesa: ${tableMin} – ${tableMax.toLocaleString()}</span>
                <HelpTip
                  title="Cómo apostar en el paño"
                  body="Elige primero tu ficha abajo ($1–$500). Selecciona un modo interno (Pleno, Caballo, Calle, Cuadro o Seisena) y toca cualquier número, o toca directo en 0, 00, Cesta, Docenas, Columnas y Rojo/Negro."
                  tip="También puedes pulsar 'Girar Rueda' sin fichas para observar la física libre."
                  align="right"
                />
              </div>
            </div>

            {/* Felt Grid (horizontally scrollable with generous touch hitboxes on phones/tablets) */}
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[700px] sm:min-w-[740px] grid grid-cols-[56px_repeat(12,minmax(0,1fr))_54px] gap-1">
                {/* 0 and 00 Column spanning 3 rows */}
                <div className="row-span-3 grid grid-rows-2 gap-1">
                  {(['00', '0'] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      disabled={spinning}
                      onClick={() => placeTypedBet('straight', `Pleno ${z}`, { numbers: [z] })}
                      className="relative flex items-center justify-center rounded bg-[#057A55] hover:bg-[#059669] active:scale-[0.97] border border-[#C9A24D]/45 font-mono tabular-nums text-sm font-bold text-white transition-all"
                    >
                      {z}
                      {renderChipMarker(betAmountByKey[`straight:${z}`])}
                    </button>
                  ))}
                </div>

                {/* 3 x 12 Number Cells + 2:1 Column Buttons */}
                {FELT_ROWS.map((row, rowIdx) => {
                  const colId = rowIdx === 0 ? 'col3' : rowIdx === 1 ? 'col2' : 'col1';
                  const colLabel = rowIdx === 0 ? 'Col 3' : rowIdx === 1 ? 'Col 2' : 'Col 1';
                  return (
                    <React.Fragment key={rowIdx}>
                      {row.map((num) => {
                        const color = getPocketColor(String(num));
                        const isLastHit = lastResult?.pocket === String(num) && !spinning;
                        return (
                          <button
                            key={num}
                            type="button"
                            disabled={spinning}
                            onClick={() => handleNumberClick(num)}
                            className={`relative h-11 sm:h-9 rounded font-mono tabular-nums text-xs font-bold text-white border active:scale-[0.96] transition-all ${
                              color === 'red'
                                ? 'bg-[#991B1B] hover:bg-[#B91C1C] border-white/15'
                                : 'bg-[#141920] hover:bg-[#1F2732] border-white/15'
                            } ${isLastHit ? 'ring-2 ring-[#DFC07A]' : ''}`}
                          >
                            {num}
                            {renderChipMarker(betAmountByKey[`straight:${num}`])}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        disabled={spinning}
                        onClick={() => placeTypedBet('column', colLabel, { selection: colId })}
                        className="relative h-11 sm:h-9 rounded bg-[#09291C] hover:bg-[#124531] active:scale-[0.96] border border-[#C9A24D]/40 text-[11px] font-semibold text-emerald-100 transition-all"
                      >
                        2:1
                        {renderChipMarker(betAmountByKey[`column:${colId}`])}
                      </button>
                    </React.Fragment>
                  );
                })}

                {/* Dozens Row */}
                <div />
                {(
                  [
                    { id: '1st12', label: '1ª Docena (1–12)' },
                    { id: '2nd12', label: '2ª Docena (13–24)' },
                    { id: '3rd12', label: '3ª Docena (25–36)' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    disabled={spinning}
                    onClick={() => placeTypedBet('dozen', d.label, { selection: d.id })}
                    className="relative col-span-4 h-10 sm:h-8 rounded bg-[#09291C] hover:bg-[#124531] active:scale-[0.98] border border-[#C9A24D]/35 text-xs font-semibold text-emerald-50 transition-all"
                  >
                    {d.label}
                    {renderChipMarker(betAmountByKey[`dozen:${d.id}`])}
                  </button>
                ))}
                <div />

                {/* Even-Money Outside Bets Row */}
                <div />
                {(
                  [
                    { id: 'low', label: '1 – 18', cls: 'bg-[#09291C] hover:bg-[#124531]' },
                    { id: 'even', label: 'Par', cls: 'bg-[#09291C] hover:bg-[#124531]' },
                    { id: 'red', label: 'Rojo', cls: 'bg-[#8F1919] hover:bg-[#B91C1C]' },
                    { id: 'black', label: 'Negro', cls: 'bg-[#141920] hover:bg-[#222A35]' },
                    { id: 'odd', label: 'Impar', cls: 'bg-[#09291C] hover:bg-[#124531]' },
                    { id: 'high', label: '19 – 36', cls: 'bg-[#09291C] hover:bg-[#124531]' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    disabled={spinning}
                    onClick={() => placeTypedBet('even_money', o.label, { selection: o.id })}
                    className={`relative col-span-2 h-10 sm:h-8 rounded border border-[#C9A24D]/35 text-xs font-semibold text-white active:scale-[0.97] transition-all ${o.cls}`}
                  >
                    {o.label}
                    {renderChipMarker(betAmountByKey[`even_money:${o.id}`])}
                  </button>
                ))}
                <div />
              </div>
            </div>
          </div>

          {/* Bottom Controls Bar: Pinned Touch-Friendly Chip Rack + Actions + Primary Spin CTA */}
          <div className="shrink-0 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-2 sm:py-2.5 bg-[#141A21] border-t border-white/8">
            {/* Chip Selector */}
            <div className="flex items-center justify-between sm:justify-start gap-2 overflow-x-auto no-scrollbar py-0.5">
              <span className="text-xs text-slate-400 mr-0.5 shrink-0">Ficha</span>
              <div className="flex items-center gap-2 sm:gap-2">
                {CHIPS.map((val) => {
                  const active = selectedChip === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setSelectedChip(val);
                        soundEngine.playChip(val);
                      }}
                      className={`w-11 h-11 sm:w-9 sm:h-9 rounded-full border-2 border-dashed font-mono tabular-nums text-[11px] font-bold flex items-center justify-center shrink-0 transition-transform ${
                        CHIP_STYLES[val]
                      } ${active ? 'scale-105 sm:scale-110 ring-2 ring-[#DFC07A] ring-offset-2 ring-offset-[#141A21]' : 'opacity-80 hover:opacity-100'}`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Table Actions */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={spinning || bets.length === 0}
                onClick={onUndoBet}
                className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[42px] sm:min-h-[36px] rounded-lg bg-[#1A222B] border border-white/10 text-xs font-medium text-slate-200 hover:border-white/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Deshacer</span>
              </button>
              <button
                type="button"
                disabled={spinning || bets.length === 0}
                onClick={onClearBets}
                className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[42px] sm:min-h-[36px] rounded-lg bg-[#1A222B] border border-white/10 text-xs font-medium text-slate-200 hover:border-white/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
              <button
                type="button"
                disabled={spinning || bets.length === 0}
                onClick={onDoubleBets}
                className="px-3 min-h-[42px] sm:min-h-[36px] rounded-lg bg-[#1A222B] border border-white/10 text-xs font-mono font-semibold text-slate-200 hover:border-white/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                2x
              </button>
              <button
                type="button"
                disabled={spinning || lastBets.length === 0}
                onClick={onRepeatBets}
                className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[42px] sm:min-h-[36px] rounded-lg bg-[#1A222B] border border-white/10 text-xs font-medium text-slate-200 hover:border-white/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Repetir</span>
              </button>
              <button
                type="button"
                disabled={spinning}
                onClick={() => onQuickSpins(50)}
                title="Generar 50 giros rápidos de observación para alimentar la analítica"
                className="flex items-center justify-center gap-1.5 px-3 min-h-[42px] sm:min-h-[36px] rounded-lg bg-[#1A222B] border border-[#C9A24D]/35 text-xs font-medium text-[#DFC07A] hover:bg-[#222C38] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <FastForward className="w-3.5 h-3.5" />
                +50
                <span className="hidden sm:inline"> Muestra</span>
              </button>
              <button
                type="button"
                disabled={spinning}
                onClick={onSpin}
                className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 min-h-[44px] sm:min-h-[36px] rounded-lg bg-[#C9A24D] hover:bg-[#DFC07A] text-[#0B0F13] text-xs font-bold tracking-wide disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {spinning ? 'Girando...' : 'Girar Rueda'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
