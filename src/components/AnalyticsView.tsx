import React, { useState } from 'react';
import { FastForward, HelpCircle } from 'lucide-react';
import { AMERICAN_WHEEL, type SessionAnalytics, type SpinRecord } from '../types/roulette';
import { HelpTip } from './HelpTooltip';

interface AnalyticsViewProps {
  analytics: SessionAnalytics;
  recentSpins: SpinRecord[];
  sessionName: string;
  loadingQuick: boolean;
  onQuickSpins: (count: number) => void;
  onOpenHelp: () => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  analytics,
  recentSpins,
  sessionName,
  loadingQuick,
  onQuickSpins,
  onOpenHelp,
}) => {
  const [hoveredPocket, setHoveredPocket] = useState<string | null>(null);

  const maxCount = Math.max(1, ...analytics.pockets.map((p) => p.count));
  const maxDistBin = Math.max(1, ...analytics.distance_bins);

  const hoveredStat = hoveredPocket
    ? analytics.pockets.find((p) => p.pocket === hoveredPocket) || null
    : null;

  const pColor =
    analytics.total_spins < 38
      ? 'text-slate-300'
      : analytics.p_value < 0.01
        ? 'text-rose-400'
        : analytics.p_value < 0.05
          ? 'text-amber-400'
          : 'text-emerald-400';

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5 sm:space-y-7">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/8 pb-4 sm:pb-5">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold text-[#F5EFE2] tracking-wide">
            Analítica Estadística en Python
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-400">
            {sessionName} · {analytics.total_spins.toLocaleString()} giros registrados · 38 casillas americanas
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
            disabled={loadingQuick}
            onClick={() => onQuickSpins(100)}
            className="min-h-[42px] sm:min-h-0 flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141A21] border border-white/12 text-xs font-medium text-slate-200 hover:border-[#C9A24D]/60 hover:text-[#DFC07A] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FastForward className="w-3.5 h-3.5" />
            {loadingQuick ? 'Generando...' : '+100 Muestra'}
          </button>
          <button
            type="button"
            disabled={loadingQuick}
            onClick={() => onQuickSpins(500)}
            className="min-h-[42px] sm:min-h-0 flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C9A24D] text-[#0B0F13] text-xs font-semibold hover:bg-[#DFC07A] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FastForward className="w-3.5 h-3.5" />
            +500 Giros (χ²)
          </button>
        </div>
      </div>

      {/* Primary KPI Strip (Tabular Numerals) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#141A21] border border-white/8 p-5">
          <div className="text-xs text-slate-400">
            Prueba Chi-cuadrado (df = 37)
            <HelpTip
              title="Prueba de bondad de ajuste χ²"
              body="Compara cuántas veces salió cada una de las 38 casillas frente al promedio uniforme esperado (N / 38). Si p < 0.05, existe evidencia estadística de que la rueda podría tener sesgo."
              tip="Usa al menos 190 a 500 giros para que la prueba χ² sea fiable."
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-2xl font-semibold text-white">
              {analytics.chi_squared.toFixed(2)}
            </span>
            <span className={`font-mono tabular-nums text-xs font-medium ${pColor}`}>
              p = {analytics.p_value.toFixed(4)}
            </span>
          </div>
          <div className={`mt-2 text-xs ${pColor}`}>{analytics.chi2_verdict}</div>
        </div>

        <div className="rounded-xl bg-[#141A21] border border-white/8 p-5">
          <div className="text-xs text-slate-400">
            Entropía de Shannon (H)
            <HelpTip
              title="Entropía de Shannon"
              body="Mide la incertidumbre promedio de cada giro en bits. Una ruleta americana perfectamente uniforme alcanza log₂(38) ≈ 5.248 bits. Valores bajos con muchos giros indican concentración de resultados."
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-2xl font-semibold text-white">
              {analytics.shannon_entropy.toFixed(3)}
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-400">
              / {analytics.max_entropy.toFixed(3)} bits
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-400 font-mono tabular-nums">
            Eficiencia entrópica: {analytics.entropy_ratio_pct.toFixed(1)}%
          </div>
        </div>

        <div className="rounded-xl bg-[#141A21] border border-white/8 p-5">
          <div className="text-xs text-slate-400">
            Rachas Wald-Wolfowitz (Rojo/Negro)
            <HelpTip
              title="Prueba de Rachas Wald-Wolfowitz"
              body="Evalúa si las secuencias consecutivas de Rojos y Negros ocurren de manera independiente. Detecta si hay demasiadas rachas largas o alternancias artificiales."
              align="right"
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-2xl font-semibold text-white">
              Z = {analytics.runs_red_black.z_score.toFixed(2)}
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-400">
              p = {analytics.runs_red_black.p_value.toFixed(3)}
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-400">
            {analytics.runs_red_black.verdict}
          </div>
        </div>

        <div className="rounded-xl bg-[#141A21] border border-white/8 p-5">
          <div className="text-xs text-slate-400">Retorno de Apuestas (RTP)</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-2xl font-semibold text-white">
              {analytics.financial.total_wagered > 0
                ? `${analytics.financial.empirical_rtp_pct.toFixed(2)}%`
                : '—'}
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-400">
              Teórico 94.74%
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-400 font-mono tabular-nums">
            Apostado: ${analytics.financial.total_wagered.toLocaleString()} · Neto:{' '}
            <span className={analytics.financial.net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {analytics.financial.net_profit >= 0 ? '+' : ''}${analytics.financial.net_profit.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {/* Main Analytical Visualizations: Radial Physical Wheel Heatmap + Frequency Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Radial Physical Wheel Heatmap */}
        <div className="lg:col-span-5 rounded-xl bg-[#141A21] border border-white/8 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Mapa de Calor Radial (Orden Físico)
                <HelpTip
                  title="Mapa Radial en Orden Real"
                  body="Coloca los 38 bolsillos exactamente como están en la rueda americana de casino (no en orden 1–36). Permite identificar de inmediato si los números calientes están físicamente agrupados."
                />
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Secuencia real de 38 casillas · Toca o pasa el cursor para inspeccionar Z-score
              </p>
            </div>
          </div>

          <div className="relative flex-1 flex items-center justify-center min-h-[280px] sm:min-h-[320px]">
            <svg viewBox="-190 -190 380 380" className="w-full max-w-[340px] h-auto select-none">
              {/* Reference rings */}
              <circle r="118" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
              <circle r="144" fill="none" stroke="rgba(201,162,77,0.3)" strokeDasharray="3 3" strokeWidth="1" />
              <circle r="172" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

              {analytics.pockets.map((ps, i) => {
                const a0 = (i / 38) * Math.PI * 2 - Math.PI / 2 - Math.PI / 38;
                const a1 = (i / 38) * Math.PI * 2 - Math.PI / 2 + Math.PI / 38;
                const mid = (a0 + a1) / 2;

                const ratio = analytics.total_spins > 0 ? ps.count / maxCount : 0;
                const outerBarR = 118 + ratio * 54;
                const innerR = 88;
                const midR = 116;

                const arcPath = (rIn: number, rOut: number) => {
                  const x1 = Math.cos(a0) * rOut;
                  const y1 = Math.sin(a0) * rOut;
                  const x2 = Math.cos(a1) * rOut;
                  const y2 = Math.sin(a1) * rOut;
                  const x3 = Math.cos(a1) * rIn;
                  const y3 = Math.sin(a1) * rIn;
                  const x4 = Math.cos(a0) * rIn;
                  const y4 = Math.sin(a0) * rIn;
                  return `M ${x1} ${y1} A ${rOut} ${rOut} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 0 0 ${x4} ${y4} Z`;
                };

                const pocketFill =
                  ps.color === 'red' ? '#991B1B' : ps.color === 'black' ? '#1E2530' : '#057A55';
                const heatFill =
                  ps.z_score >= 1.8
                    ? '#F59E0B'
                    : ps.z_score >= 0.7
                      ? '#C9A24D'
                      : ps.z_score <= -1.5
                        ? '#38BDF8'
                        : '#64748B';

                const isHover = hoveredPocket === ps.pocket;
                const labelR = 102;
                return (
                  <g
                    key={ps.pocket}
                    onMouseEnter={() => setHoveredPocket(ps.pocket)}
                    onMouseLeave={() => setHoveredPocket(null)}
                    onClick={() =>
                      setHoveredPocket((prev) => (prev === ps.pocket ? null : ps.pocket))
                    }
                    className="cursor-pointer"
                  >
                    <path
                      d={arcPath(innerR, midR)}
                      fill={pocketFill}
                      stroke={isHover ? '#DFC07A' : '#0B0F13'}
                      strokeWidth={isHover ? 1.5 : 0.7}
                    />
                    {ps.count > 0 && (
                      <path
                        d={arcPath(midR + 2, outerBarR)}
                        fill={heatFill}
                        fillOpacity={isHover ? 0.95 : 0.72}
                      />
                    )}
                    <text
                      x={Math.cos(mid) * labelR}
                      y={Math.sin(mid) * labelR}
                      fill="#F1F5F9"
                      fontSize="7.5"
                      fontWeight="600"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {ps.pocket}
                    </text>
                  </g>
                );
              })}

              {/* Center readout */}
              <circle r="76" fill="#0E1319" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
              {hoveredStat ? (
                <>
                  <text y="-22" textAnchor="middle" fill="#94A3B8" fontSize="10">
                    Casilla #{hoveredStat.wheel_index + 1}
                  </text>
                  <text
                    y="2"
                    textAnchor="middle"
                    fill="#F8FAFC"
                    fontSize="24"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {hoveredStat.pocket}
                  </text>
                  <text
                    y="22"
                    textAnchor="middle"
                    fill="#DFC07A"
                    fontSize="11"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {hoveredStat.count}x ({hoveredStat.frequency_pct.toFixed(2)}%)
                  </text>
                  <text
                    y="38"
                    textAnchor="middle"
                    fill={Math.abs(hoveredStat.z_score) >= 1.96 ? '#F59E0B' : '#94A3B8'}
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    Z = {hoveredStat.z_score >= 0 ? '+' : ''}{hoveredStat.z_score.toFixed(2)}
                  </text>
                </>
              ) : (
                <>
                  <text y="-10" textAnchor="middle" fill="#94A3B8" fontSize="10">
                    Teórico / Casilla
                  </text>
                  <text
                    y="12"
                    textAnchor="middle"
                    fill="#DFC07A"
                    fontSize="18"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    2.63%
                  </text>
                  <text y="30" textAnchor="middle" fill="#64748B" fontSize="9.5">
                    1 / 38 (EE. UU.)
                  </text>
                </>
              )}
            </svg>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Caliente (Z ≥ +1.8)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#64748B]" /> Normal
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" /> Frío (Z ≤ -1.5)
            </span>
          </div>
        </div>

        {/* Right Column: Frequency Distribution + Octants + Consecutive Pocket Distance */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          {/* 38-Pocket Frequency Bar Chart */}
          <div className="rounded-xl bg-[#141A21] border border-white/8 p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Frecuencia Empírica por Casilla (0, 00, 1–36)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Línea punteada dorada = frecuencia esperada uniforme ({analytics.total_spins > 0 ? (analytics.total_spins / 38).toFixed(1) : '0'} giros)
                </p>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg viewBox="0 0 760 190" className="w-full min-w-[620px] h-[190px]">
                {/* Expected theoretical line */}
                {analytics.total_spins > 0 && (
                  <line
                    x1="10"
                    x2="750"
                    y1={155 - ((analytics.total_spins / 38) / maxCount) * 130}
                    y2={155 - ((analytics.total_spins / 38) / maxCount) * 130}
                    stroke="#C9A24D"
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />
                )}
                {analytics.pockets.map((ps, i) => {
                  const x = 14 + i * 19.4;
                  const h = analytics.total_spins > 0 ? (ps.count / maxCount) * 130 : 2;
                  const fill =
                    ps.color === 'red' ? '#DC2626' : ps.color === 'black' ? '#475569' : '#10B981';
                  return (
                    <g
                      key={ps.pocket}
                      onMouseEnter={() => setHoveredPocket(ps.pocket)}
                      onMouseLeave={() => setHoveredPocket(null)}
                      onClick={() =>
                        setHoveredPocket((prev) => (prev === ps.pocket ? null : ps.pocket))
                      }
                      className="cursor-pointer"
                    >
                      <rect
                        x={x}
                        y={155 - h}
                        width="13"
                        height={Math.max(2, h)}
                        rx="2"
                        fill={fill}
                        fillOpacity={hoveredPocket === ps.pocket ? 1 : 0.85}
                      />
                      <text
                        x={x + 6.5}
                        y="172"
                        textAnchor="middle"
                        fill="#94A3B8"
                        fontSize="8.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {ps.pocket}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* 8-Sector Deflector Octants & Consecutive Pocket Distance */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 flex-1">
            <div className="rounded-xl bg-[#141A21] border border-white/8 p-5">
              <h3 className="text-sm font-semibold text-white">Sectores Físicos (8 Octantes)</h3>
              <p className="text-xs text-slate-400 mt-0.5 mb-3">
                Distribución alineada a los 8 diamantes deflectores
              </p>
              <div className="space-y-2">
                {analytics.octants.map((oct) => {
                  const diff = oct.pct - oct.theoretical_pct;
                  return (
                    <div key={oct.sector} className="text-xs">
                      <div className="flex items-center justify-between font-mono tabular-nums mb-1">
                        <span className="text-slate-300">
                          {oct.sector}{' '}
                          <span className="text-slate-500 text-[10px]">
                            ({oct.pockets[0]}…{oct.pockets[oct.pockets.length - 1]})
                          </span>
                        </span>
                        <span className="text-slate-200">
                          {oct.count} ({oct.pct.toFixed(1)}%){' '}
                          <span className={Math.abs(diff) > 3 ? 'text-amber-400' : 'text-slate-500'}>
                            {diff >= 0 ? '+' : ''}{diff.toFixed(1)}
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/6 overflow-hidden">
                        <div
                          className="h-full bg-[#C9A24D]"
                          style={{ width: `${Math.min(100, oct.pct * 3.5)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl bg-[#141A21] border border-white/8 p-5 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Distancia entre Giros Consecutivos
                  <HelpTip
                    title="Detector de Firma del Crupier"
                    body="Calcula la distancia física mínima (0 a 19 bolsillos) entre el número ganador del giro anterior y el actual. En una rueda justa todas las distancias se distribuyen de forma plana."
                    align="right"
                  />
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 mb-3">
                  Separación en bolsillos (0–19) entre giro t y t+1 (detector de firma del crupier)
                </p>
                <div className="flex items-end gap-1 h-[120px] pt-2">
                  {analytics.distance_bins.map((cnt, dist) => (
                    <div key={dist} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                      <div
                        title={`Distancia ${dist} casillas: ${cnt} veces`}
                        className="w-full rounded-t bg-[#C9A24D]/75 hover:bg-[#DFC07A] transition-colors"
                        style={{ height: `${Math.max(4, (cnt / maxDistBin) * 100)}%` }}
                      />
                      {dist % 3 === 0 && (
                        <span className="text-[9px] font-mono tabular-nums text-slate-500">{dist}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-white/8 grid grid-cols-3 gap-2 text-center font-mono tabular-nums text-xs">
                <div>
                  <div className="text-slate-400 text-[11px]">Racha Rojo</div>
                  <div className="text-rose-400 font-semibold mt-0.5">{analytics.max_streaks.red}</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[11px]">Racha Negro</div>
                  <div className="text-slate-200 font-semibold mt-0.5">{analytics.max_streaks.black}</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[11px]">Sin Ceros</div>
                  <div className="text-emerald-400 font-semibold mt-0.5">{analytics.max_streaks.no_zero}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Hot / Cold + Proportions + Recent Spins Telemetry Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Hot & Cold + Outside Proportions */}
        <div className="lg:col-span-4 rounded-xl bg-[#141A21] border border-white/8 p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-white mb-2.5">Números Calientes y Fríos</h3>
            <div className="space-y-3">
              <div>
                <div className="text-xs text-amber-400 mb-1.5">Mayor frecuencia observada</div>
                <div className="grid grid-cols-6 gap-1.5">
                  {analytics.hot_numbers.map((h) => (
                    <div
                      key={h.pocket}
                      className="rounded-lg bg-[#0E1319] border border-white/8 py-1.5 text-center"
                    >
                      <div
                        className={`font-mono tabular-nums text-xs font-bold ${
                          h.color === 'red' ? 'text-rose-400' : h.color === 'green' ? 'text-emerald-400' : 'text-slate-200'
                        }`}
                      >
                        {h.pocket}
                      </div>
                      <div className="font-mono tabular-nums text-[10px] text-slate-400">{h.count}x</div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs text-sky-400 mb-1.5">Menor frecuencia observada</div>
                <div className="grid grid-cols-6 gap-1.5">
                  {analytics.cold_numbers.map((c) => (
                    <div
                      key={c.pocket}
                      className="rounded-lg bg-[#0E1319] border border-white/8 py-1.5 text-center"
                    >
                      <div
                        className={`font-mono tabular-nums text-xs font-bold ${
                          c.color === 'red' ? 'text-rose-400' : c.color === 'green' ? 'text-emerald-400' : 'text-slate-200'
                        }`}
                      >
                        {c.pocket}
                      </div>
                      <div className="font-mono tabular-nums text-[10px] text-slate-400">{c.count}x</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/8 space-y-2.5 text-xs">
            <h3 className="text-sm font-semibold text-white">Proporciones Externas</h3>
            {[
              {
                label: 'Rojo / Negro / Verde',
                vals: `${analytics.colors.red} / ${analytics.colors.black} / ${analytics.colors.green}`,
                theory: '47.4% / 47.4% / 5.3%',
              },
              {
                label: 'Par / Impar',
                vals: `${analytics.parity.even} / ${analytics.parity.odd}`,
                theory: '47.4% / 47.4%',
              },
              {
                label: '1–18 / 19–36',
                vals: `${analytics.halves.low} / ${analytics.halves.high}`,
                theory: '47.4% / 47.4%',
              },
              {
                label: 'Docenas 1 / 2 / 3',
                vals: `${analytics.dozens['1st12']} / ${analytics.dozens['2nd12']} / ${analytics.dozens['3rd12']}`,
                theory: '31.6% c/u',
              },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between font-mono tabular-nums">
                <span className="font-sans text-slate-400">{row.label}</span>
                <span className="text-slate-200">
                  {row.vals} <span className="text-slate-500 text-[10px]">({row.theory})</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Spins Python Audit Log */}
        <div className="lg:col-span-8 rounded-xl bg-[#141A21] border border-white/8 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-white">
              Registro de Auditoría y Telemetría de Giros
            </h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              Últimos {Math.min(recentSpins.length, 25)} giros · {AMERICAN_WHEEL.length} bolsillos
            </span>
          </div>

          <div className="overflow-x-auto max-h-[340px]">
            <table className="w-full min-w-[600px] text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#141A21] text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-3 font-medium">#</th>
                  <th className="py-2 px-3 font-medium">Número</th>
                  <th className="py-2 px-3 font-medium">Índice Rueda</th>
                  <th className="py-2 px-3 font-medium">Motor Python</th>
                  <th className="py-2 px-3 font-medium">Deflector / Rebote</th>
                  <th className="py-2 px-3 font-medium text-right">Apostado</th>
                  <th className="py-2 pl-3 font-medium text-right">Neto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 font-mono tabular-nums">
                {recentSpins.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center font-sans text-slate-500">
                      Aún no hay giros en esta sesión. Gira la rueda 3D o usa &ldquo;+100 Giros de Muestreo&rdquo;.
                    </td>
                  </tr>
                ) : (
                  recentSpins.slice(0, 25).map((sp) => (
                    <tr key={sp.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-3 text-slate-400">{sp.spin_number}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-5 rounded text-[11px] font-bold text-white ${
                            sp.color === 'red'
                              ? 'bg-[#991B1B]'
                              : sp.color === 'black'
                                ? 'bg-[#1F2733] border border-white/15'
                                : 'bg-[#047857]'
                          }`}
                        >
                          {sp.pocket}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-300">#{sp.wheel_index + 1}</td>
                      <td className="py-2 px-3 text-slate-300">{sp.engine}</td>
                      <td className="py-2 px-3 text-slate-400">
                        D{(sp.kinematics?.deflector_index ?? 0) + 1} ·{' '}
                        {(sp.kinematics?.bounce_hops ?? 0) >= 0 ? '+' : ''}
                        {sp.kinematics?.bounce_hops ?? 0} pos
                      </td>
                      <td className="py-2 px-3 text-right text-slate-300">
                        ${sp.total_wagered.toFixed(2)}
                      </td>
                      <td
                        className={`py-2 pl-3 text-right font-semibold ${
                          sp.net_profit > 0
                            ? 'text-emerald-400'
                            : sp.net_profit < 0
                              ? 'text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {sp.net_profit > 0 ? '+' : ''}${sp.net_profit.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
