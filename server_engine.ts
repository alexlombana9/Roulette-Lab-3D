/**
 * Native Node.js fallback engine with full mathematical and API parity to python_engine/.
 * Automatically activated when deploying to pure Node.js containers (e.g. Cloud Run)
 * where the python3 binary is not installed.
 */

import crypto from 'crypto';
import express, { type Router } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const AMERICAN_WHEEL: string[] = [
  '0', '28', '9', '26', '30', '11', '7', '20', '32', '17',
  '5', '22', '34', '15', '3', '24', '36', '13', '1',
  '00', '27', '10', '25', '29', '12', '8', '19', '31', '18',
  '6', '21', '33', '16', '4', '23', '35', '14', '2',
];

const POCKET_TO_INDEX: Record<string, number> = Object.fromEntries(
  AMERICAN_WHEEL.map((p, i) => [p, i]),
);
const VALID_POCKETS = new Set(AMERICAN_WHEEL);

const RED_NUMBERS = new Set([
  '1', '3', '5', '7', '9', '12', '14', '16', '18',
  '19', '21', '23', '25', '27', '30', '32', '34', '36',
]);
const BLACK_NUMBERS = new Set([
  '2', '4', '6', '8', '10', '11', '13', '15', '17',
  '20', '22', '24', '26', '28', '29', '31', '33', '35',
]);
const GREEN_NUMBERS = new Set(['0', '00']);

const COL_1 = new Set(Array.from({ length: 12 }, (_, i) => String(i * 3 + 1)));
const COL_2 = new Set(Array.from({ length: 12 }, (_, i) => String(i * 3 + 2)));
const COL_3 = new Set(Array.from({ length: 12 }, (_, i) => String(i * 3 + 3)));

const DOZEN_1 = new Set(Array.from({ length: 12 }, (_, i) => String(i + 1)));
const DOZEN_2 = new Set(Array.from({ length: 12 }, (_, i) => String(i + 13)));
const DOZEN_3 = new Set(Array.from({ length: 12 }, (_, i) => String(i + 25)));

const LOW_NUMBERS = new Set(Array.from({ length: 18 }, (_, i) => String(i + 1)));
const HIGH_NUMBERS = new Set(Array.from({ length: 18 }, (_, i) => String(i + 19)));
const EVEN_NUMBERS = new Set(Array.from({ length: 18 }, (_, i) => String((i + 1) * 2)));
const ODD_NUMBERS = new Set(Array.from({ length: 18 }, (_, i) => String(i * 2 + 1)));
const BASKET_NUMBERS = new Set(['0', '00', '1', '2', '3']);

const BET_PAYOUT_MULTIPLIER: Record<string, number> = {
  straight: 35,
  split: 17,
  street: 11,
  corner: 8,
  basket: 6,
  sixline: 5,
  dozen: 2,
  column: 2,
  even_money: 1,
};

interface PhysicsConfig {
  rotor_omega: number;
  ball_omega: number;
  track_friction: number;
  rotor_friction: number;
  drop_omega: number;
  deflector_scatter: number;
  wheel_tilt: number;
  tilt_pocket: number;
}

interface TableConfig {
  engine: 'physics' | 'csprng' | 'prng_mt' | 'prng_lcg';
  seed: number;
  prng_step: number;
  table_min: number;
  table_max: number;
  surrender_rule: boolean;
  physics: PhysicsConfig;
  bias_map: Record<string, number>;
}

interface SessionRow {
  id: number;
  name: string;
  created_at: string;
  initial_bankroll: number;
  current_bankroll: number;
  is_active: number;
}

interface SpinRow {
  id: number;
  session_id: number;
  spin_number: number;
  created_at: string;
  pocket: string;
  wheel_index: number;
  color: string;
  engine: string;
  total_wagered: number;
  total_return: number;
  net_profit: number;
  bets: Array<Record<string, unknown>>;
  kinematics: Record<string, unknown>;
}

interface ExperimentRow {
  id: number;
  kind: string;
  title: string;
  created_at: string;
  params: Record<string, unknown>;
  summary: Record<string, unknown>;
}

interface PersistedState {
  nextSessionId: number;
  nextSpinId: number;
  nextExperimentId: number;
  config: TableConfig;
  sessions: SessionRow[];
  spins: SpinRow[];
  experiments: ExperimentRow[];
}

const DEFAULT_PHYSICS: PhysicsConfig = {
  rotor_omega: 2.45,
  ball_omega: 13.5,
  track_friction: 1.65,
  rotor_friction: 0.08,
  drop_omega: 4.2,
  deflector_scatter: 1.8,
  wheel_tilt: 0.0,
  tilt_pocket: 0,
};

const DEFAULT_CONFIG: TableConfig = {
  engine: 'physics',
  seed: 20260417,
  prng_step: 0,
  table_min: 1.0,
  table_max: 5000.0,
  surrender_rule: false,
  physics: { ...DEFAULT_PHYSICS },
  bias_map: {},
};

function utcNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function roundTo(n: number, decimals: number): number {
  const f = Math.pow(10, decimals);
  return Math.round((n + Number.EPSILON) * f) / f;
}

function getPocketColor(pocket: string): 'red' | 'black' | 'green' {
  if (RED_NUMBERS.has(pocket)) return 'red';
  if (BLACK_NUMBERS.has(pocket)) return 'black';
  return 'green';
}

function cryptoUniform(): number {
  const buf = crypto.randomBytes(6);
  const int48 = buf.readUIntBE(0, 6);
  return int48 / 281474976710656; // 2^48
}

function cryptoRandRange(maxExclusive: number): number {
  return crypto.randomInt(0, maxExclusive);
}

/** Classical 32-bit LCG (Numerical Recipes) */
class LCGGenerator {
  private state: number;
  constructor(seed: number, steps = 0) {
    this.state = (Math.floor(seed) >>> 0);
    for (let i = 0; i < steps; i++) this.nextUint32();
  }
  nextUint32(): number {
    this.state = (Math.imul(1664525, this.state) + 1013904223) >>> 0;
    return this.state;
  }
  random(): number {
    return this.nextUint32() / 4294967296;
  }
}

/** Standard MT19937 Mersenne Twister */
class MT19937 {
  private mt = new Uint32Array(624);
  private index = 624;

  constructor(seed: number, steps = 0) {
    this.mt[0] = seed >>> 0;
    for (let i = 1; i < 624; i++) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      this.mt[i] = (Math.imul(1812433253, prev) + i) >>> 0;
    }
    for (let s = 0; s < steps; s++) this.random();
  }

  private twist(): void {
    for (let i = 0; i < 624; i++) {
      const y = (this.mt[i] & 0x80000000) + (this.mt[(i + 1) % 624] & 0x7fffffff);
      this.mt[i] = (this.mt[(i + 397) % 624] ^ (y >>> 1)) >>> 0;
      if ((y & 1) !== 0) {
        this.mt[i] = (this.mt[i] ^ 0x9908b0df) >>> 0;
      }
    }
    this.index = 0;
  }

  nextUint32(): number {
    if (this.index >= 624) this.twist();
    let y = this.mt[this.index++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  random(): number {
    const a = this.nextUint32() >>> 5;
    const b = this.nextUint32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }
}

function gaussianFromUniforms(u1: number, u2: number): number {
  const safeU1 = Math.max(1e-12, Math.min(1 - 1e-12, u1));
  return Math.sqrt(-2 * Math.log(safeU1)) * Math.cos(2 * Math.PI * u2);
}

function buildPocketWeights(
  biasMap?: Record<string, number>,
  wheelTilt = 0,
  tiltPocket = 0,
): number[] {
  const weights = new Array<number>(38).fill(1.0);
  if (biasMap) {
    for (const [pocketStr, mult] of Object.entries(biasMap)) {
      const idx = POCKET_TO_INDEX[pocketStr];
      if (idx !== undefined) {
        const m = Math.max(0.05, Math.min(20.0, Number(mult)));
        if (Number.isFinite(m)) weights[idx] *= m;
      }
    }
  }
  if (wheelTilt > 0.001) {
    const clampedTilt = Math.max(0, Math.min(1, wheelTilt));
    const center = ((Math.floor(tiltPocket) % 38) + 38) % 38;
    for (let i = 0; i < 38; i++) {
      const angularDist = (2 * Math.PI * (i - center)) / 38;
      const tiltFactor = 1 + clampedTilt * 1.45 * Math.cos(angularDist);
      weights[i] *= Math.max(0.2, tiltFactor);
    }
  }
  return weights;
}

function weightedChoiceIndex(u: number, weights: number[]): number {
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i];
  const target = u * total;
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i];
    if (target <= acc) return i;
  }
  return 37;
}

function bisectLeft(cdf: number[], x: number): number {
  let lo = 0;
  let hi = cdf.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cdf[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Lanczos log-gamma approximation for exact regularized incomplete gamma */
function lgamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  }
  const zz = z - 1;
  let x = p[0];
  for (let i = 1; i < p.length; i++) {
    x += p[i] / (zz + i);
  }
  const t = zz + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zz + 0.5) * Math.log(t) - t + Math.log(x);
}

function regularizedGammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  const gln = lgamma(a);
  let ap = a;
  let term = 1 / a;
  let total = term;
  for (let i = 0; i < 300; i++) {
    ap += 1;
    term *= x / ap;
    total += term;
    if (Math.abs(term) < Math.abs(total) * 1e-12) break;
  }
  return total * Math.exp(-x + a * Math.log(x) - gln);
}

function regularizedGammaQ(a: number, x: number): number {
  const gln = lgamma(a);
  let b = x + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 300; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-12) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}

function chi2PValue(chi2Stat: number, df = 37): number {
  if (chi2Stat <= 0) return 1.0;
  const a = df / 2;
  const x = chi2Stat / 2;
  if (x < a + 1) return Math.max(0, Math.min(1, 1 - regularizedGammaP(a, x)));
  return Math.max(0, Math.min(1, regularizedGammaQ(a, x)));
}

/** Abramowitz & Stegun 7.1.26 erfc approximation (max error < 1.5e-7) */
function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? ans : 2 - ans;
}

function waldWolfowitzRunsTest(binarySeq: number[]) {
  const n = binarySeq.length;
  if (n < 6) {
    return {
      sample_size: n,
      runs: 0,
      expected_runs: 0.0,
      z_score: 0.0,
      p_value: 1.0,
      verdict: 'Muestra insuficiente',
    };
  }
  let n1 = 0;
  for (let i = 0; i < n; i++) n1 += binarySeq[i];
  const n0 = n - n1;
  if (n1 === 0 || n0 === 0) {
    return {
      sample_size: n,
      runs: 1,
      expected_runs: 1.0,
      z_score: 0.0,
      p_value: 1.0,
      verdict: 'Sin alternancia',
    };
  }
  let runs = 1;
  for (let i = 1; i < n; i++) {
    if (binarySeq[i] !== binarySeq[i - 1]) runs++;
  }
  const expected = (2 * n1 * n0) / n + 1;
  const denom = n * n * (n - 1);
  const variance = denom > 0 ? (2 * n1 * n0 * (2 * n1 * n0 - n)) / denom : 0;
  const std = Math.sqrt(Math.max(1e-12, variance));
  const z = (runs - expected) / std;
  const pVal = erfcApprox(Math.abs(z) / Math.SQRT2);
  return {
    sample_size: n,
    runs,
    expected_runs: roundTo(expected, 2),
    z_score: roundTo(z, 3),
    p_value: roundTo(pVal, 4),
    verdict: pVal >= 0.05 ? 'Independiente (Aleatoria)' : 'Patrón de rachas atípico (p < 0.05)',
  };
}

function resolveBetTargets(bet: Record<string, unknown>): {
  betType: string;
  targetSet: Set<string>;
  payoutRatio: number;
} {
  const betType = String(bet.type || '').toLowerCase().trim();
  const payoutRatio = BET_PAYOUT_MULTIPLIER[betType];
  if (payoutRatio === undefined) {
    throw new Error(`Tipo de apuesta no válido: ${betType}`);
  }
  const selection = bet.selection;
  let numbers = bet.numbers as unknown[] | undefined;

  if (betType === 'even_money') {
    const key = String(selection || '').toLowerCase().trim();
    const map: Record<string, Set<string>> = {
      red: RED_NUMBERS,
      black: BLACK_NUMBERS,
      even: EVEN_NUMBERS,
      odd: ODD_NUMBERS,
      low: LOW_NUMBERS,
      high: HIGH_NUMBERS,
    };
    if (!map[key]) throw new Error(`Selección de suerte sencilla no válida: ${key}`);
    return { betType, targetSet: map[key], payoutRatio };
  }
  if (betType === 'dozen') {
    const key = String(selection || '').toLowerCase().trim();
    const map: Record<string, Set<string>> = {
      '1st12': DOZEN_1,
      '2nd12': DOZEN_2,
      '3rd12': DOZEN_3,
    };
    if (!map[key]) throw new Error(`Docena no válida: ${key}`);
    return { betType, targetSet: map[key], payoutRatio };
  }
  if (betType === 'column') {
    const key = String(selection || '').toLowerCase().trim();
    const map: Record<string, Set<string>> = {
      col1: COL_1,
      col2: COL_2,
      col3: COL_3,
    };
    if (!map[key]) throw new Error(`Columna no válida: ${key}`);
    return { betType, targetSet: map[key], payoutRatio };
  }
  if (betType === 'basket') {
    return { betType, targetSet: BASKET_NUMBERS, payoutRatio };
  }

  if (!Array.isArray(numbers) || numbers.length === 0) {
    if (selection !== undefined && selection !== null) {
      numbers = [String(selection)];
    } else {
      throw new Error('La apuesta interna debe incluir los números cubiertos.');
    }
  }
  const pocketSet = new Set(numbers.map((n) => String(n).trim()));
  for (const p of pocketSet) {
    if (!VALID_POCKETS.has(p)) {
      throw new Error('La apuesta contiene casillas inexistentes.');
    }
  }
  const expectedSizes: Record<string, number> = {
    straight: 1,
    split: 2,
    street: 3,
    corner: 4,
    sixline: 6,
  };
  if (pocketSet.size !== expectedSizes[betType]) {
    throw new Error(
      `La apuesta '${betType}' requiere exactamente ${expectedSizes[betType]} números.`,
    );
  }
  return { betType, targetSet: pocketSet, payoutRatio };
}

function evaluateBets(
  bets: Array<Record<string, unknown>>,
  winningPocket: string,
  tableMin: number,
  tableMax: number,
  surrenderRule: boolean,
) {
  let totalWagered = 0;
  let totalReturn = 0;
  const evaluated: Array<Record<string, unknown>> = [];
  const isZero = GREEN_NUMBERS.has(winningPocket);

  for (const rawBet of bets) {
    const amount = Number(rawBet.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('El monto de cada apuesta debe ser positivo.');
    }
    if (amount < tableMin || amount > tableMax) {
      throw new Error(`Cada apuesta debe estar entre $${tableMin} y $${tableMax}.`);
    }
    const { betType, targetSet, payoutRatio } = resolveBetTargets(rawBet);
    totalWagered += amount;

    const won = targetSet.has(winningPocket);
    let surrendered = false;
    let grossReturn = 0;
    if (won) {
      grossReturn = amount * (payoutRatio + 1);
    } else if (surrenderRule && betType === 'even_money' && isZero) {
      surrendered = true;
      grossReturn = amount * 0.5;
    }

    totalReturn += grossReturn;
    evaluated.push({
      id: String(rawBet.id || ''),
      label: String(rawBet.label || rawBet.selection || betType),
      type: betType,
      selection: rawBet.selection ?? null,
      numbers: Array.from(targetSet).sort((a, b) => POCKET_TO_INDEX[a] - POCKET_TO_INDEX[b]),
      amount: roundTo(amount, 2),
      payout_ratio: `${payoutRatio}:1`,
      won,
      surrendered,
      gross_return: roundTo(grossReturn, 2),
      net_profit: roundTo(grossReturn - amount, 2),
    });
  }

  return {
    total_wagered: roundTo(totalWagered, 2),
    total_return: roundTo(totalReturn, 2),
    net_profit: roundTo(totalReturn - totalWagered, 2),
    bets: evaluated,
  };
}

class NodeRouletteSim {
  private mtRng: MT19937;
  private lcgRng: LCGGenerator;
  private lastSeed: number | null = null;
  private lastStep = -1;

  constructor(config: TableConfig) {
    this.mtRng = new MT19937(DEFAULT_CONFIG.seed);
    this.lcgRng = new LCGGenerator(DEFAULT_CONFIG.seed);
    this.syncPrng(config);
  }

  syncPrng(config: TableConfig): void {
    const seed = Math.floor(config.seed ?? DEFAULT_CONFIG.seed);
    const step = Math.floor(config.prng_step ?? 0);
    if (seed !== this.lastSeed || step !== this.lastStep) {
      this.mtRng = new MT19937(seed, step);
      this.lcgRng = new LCGGenerator(seed, step);
      this.lastSeed = seed;
      this.lastStep = step;
    }
  }

  private uniform(engine: string): number {
    if (engine === 'prng_mt') {
      this.lastStep += 1;
      return this.mtRng.random();
    }
    if (engine === 'prng_lcg') {
      this.lastStep += 1;
      return this.lcgRng.random();
    }
    return cryptoUniform();
  }

  spinOnce(config: TableConfig) {
    this.syncPrng(config);
    const engine = config.engine || 'physics';
    const physics: PhysicsConfig = { ...DEFAULT_PHYSICS, ...(config.physics || {}) };
    const biasMap = config.bias_map || {};
    const hasBias = Object.values(biasMap).some((v) => Math.abs(Number(v) - 1.0) > 1e-4);
    const tilt = engine === 'physics' ? Number(physics.wheel_tilt || 0) : 0;
    const tiltPocket = ((Math.floor(physics.tilt_pocket || 0) % 38) + 38) % 38;

    let finalIdx = 0;
    let kinematics: Record<string, unknown> = {};

    if (engine === 'physics') {
      const rotorOmega = Math.max(0.8, physics.rotor_omega * (0.92 + 0.16 * cryptoUniform()));
      const ballOmega = Math.max(6.0, physics.ball_omega * (0.93 + 0.14 * cryptoUniform()));
      const trackFriction = Math.max(0.5, physics.track_friction);
      const rotorFriction = Math.max(0.01, physics.rotor_friction);
      const dropOmega = Math.max(1.8, Math.min(ballOmega - 1.5, physics.drop_omega));
      const scatterSigma = Math.max(0.2, physics.deflector_scatter);

      const dropTime = Math.max(1.6, Math.min(4.2, (ballOmega - dropOmega) / trackFriction));
      const settleTime = 1.45 + 0.45 * cryptoUniform();
      const totalDuration = dropTime + settleTime;

      const rotorStart = cryptoUniform() * 2 * Math.PI;
      const ballStart = cryptoUniform() * 2 * Math.PI;

      const rotorAtDrop = rotorStart + rotorOmega * dropTime - 0.5 * rotorFriction * dropTime * dropTime;
      const ballAtDrop = ballStart - (ballOmega * dropTime - 0.5 * trackFriction * dropTime * dropTime);

      const normBallDrop = ((ballAtDrop % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const deflectorIdx = Math.round(normBallDrop / (Math.PI / 4)) % 8;

      const relAngle = (((ballAtDrop - rotorAtDrop) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const rawPocketIdx = Math.round((relAngle / (2 * Math.PI)) * 38) % 38;

      const z = gaussianFromUniforms(cryptoUniform(), cryptoUniform());
      const bounceHops = Math.round(z * scatterSigma);
      const candidateIdx = (((rawPocketIdx + bounceHops) % 38) + 38) % 38;

      if (hasBias || tilt > 0.001) {
        const weights = buildPocketWeights(biasMap, tilt, tiltPocket);
        const biasStrength = Math.min(0.85, tilt * 0.6 + (hasBias ? 0.55 : 0));
        finalIdx =
          cryptoUniform() < biasStrength
            ? weightedChoiceIndex(cryptoUniform(), weights)
            : candidateIdx;
      } else {
        finalIdx = candidateIdx;
      }

      kinematics = {
        engine: 'physics',
        rotor_start_angle: roundTo(rotorStart, 4),
        rotor_omega: roundTo(rotorOmega, 3),
        rotor_friction: roundTo(rotorFriction, 3),
        ball_start_angle: roundTo(ballStart, 4),
        ball_omega: roundTo(ballOmega, 3),
        track_friction: roundTo(trackFriction, 3),
        drop_time: roundTo(dropTime, 3),
        settle_time: roundTo(settleTime, 3),
        total_duration: roundTo(totalDuration, 3),
        deflector_index: deflectorIdx,
        bounce_hops: bounceHops,
        wheel_tilt: roundTo(tilt, 3),
        final_pocket_index: finalIdx,
      };
    } else {
      const weights = buildPocketWeights(biasMap);
      const u = this.uniform(engine);
      finalIdx = hasBias ? weightedChoiceIndex(u, weights) : Math.min(37, Math.floor(u * 38));
      const dropTime = roundTo(2.1 + 0.9 * cryptoUniform(), 3);
      const settleTime = roundTo(1.35 + 0.35 * cryptoUniform(), 3);
      kinematics = {
        engine,
        seed: engine !== 'csprng' ? config.seed : null,
        prng_step: engine !== 'csprng' ? this.lastStep : null,
        uniform_sample: roundTo(u, 8),
        rotor_start_angle: roundTo(cryptoUniform() * 2 * Math.PI, 4),
        rotor_omega: roundTo(2.2 + 0.5 * cryptoUniform(), 3),
        rotor_friction: 0.08,
        ball_start_angle: roundTo(cryptoUniform() * 2 * Math.PI, 4),
        ball_omega: roundTo(12.5 + 2.2 * cryptoUniform(), 3),
        track_friction: 1.65,
        drop_time: dropTime,
        settle_time: settleTime,
        total_duration: roundTo(dropTime + settleTime, 3),
        deflector_index: finalIdx % 8,
        bounce_hops: (finalIdx % 5) - 2,
        wheel_tilt: 0.0,
        final_pocket_index: finalIdx,
      };
    }

    const pocket = AMERICAN_WHEEL[finalIdx];
    return {
      pocket,
      wheel_index: finalIdx,
      color: getPocketColor(pocket),
      engine,
      prng_step: this.lastStep,
      kinematics,
    };
  }
}

function fastBatchDraw(
  numSpins: number,
  engine: string,
  seed: number,
  biasMap?: Record<string, number>,
  physics?: PhysicsConfig | null,
): number[] {
  const phys = { ...DEFAULT_PHYSICS, ...(physics || {}) };
  const tilt = engine === 'physics' ? Number(phys.wheel_tilt || 0) : 0;
  const tiltPocket = ((Math.floor(phys.tilt_pocket || 0) % 38) + 38) % 38;
  const hasBias =
    Boolean(biasMap && Object.values(biasMap).some((v) => Math.abs(Number(v) - 1) > 1e-4)) ||
    tilt > 0.001;

  const weights = buildPocketWeights(biasMap, tilt, tiltPocket);
  const totalW = weights.reduce((a, b) => a + b, 0);
  const cdf = new Array<number>(38);
  let acc = 0;
  for (let i = 0; i < 38; i++) {
    acc += weights[i] / totalW;
    cdf[i] = acc;
  }
  cdf[37] = 1.0;

  const out = new Array<number>(numSpins);
  if (engine === 'csprng') {
    if (!hasBias) {
      for (let i = 0; i < numSpins; i++) out[i] = cryptoRandRange(38);
      return out;
    }
    for (let i = 0; i < numSpins; i++) out[i] = bisectLeft(cdf, cryptoUniform());
    return out;
  }
  if (engine === 'prng_mt') {
    const mt = new MT19937(seed);
    if (!hasBias) {
      for (let i = 0; i < numSpins; i++) out[i] = Math.min(37, Math.floor(mt.random() * 38));
      return out;
    }
    for (let i = 0; i < numSpins; i++) out[i] = bisectLeft(cdf, mt.random());
    return out;
  }
  if (engine === 'prng_lcg') {
    const lcg = new LCGGenerator(seed);
    if (!hasBias) {
      for (let i = 0; i < numSpins; i++) out[i] = Math.min(37, Math.floor(lcg.random() * 38));
      return out;
    }
    for (let i = 0; i < numSpins; i++) out[i] = bisectLeft(cdf, lcg.random());
    return out;
  }

  // Physics batch mode
  const rng = seed ? new MT19937(seed) : null;
  const nextU = () => (rng ? rng.random() : cryptoUniform());
  if (!hasBias) {
    const scatter = Math.max(0.3, phys.deflector_scatter);
    let pos = Math.floor(nextU() * 38);
    for (let i = 0; i < numSpins; i++) {
      const z = gaussianFromUniforms(nextU(), nextU());
      const step = Math.round(19 + z * (6.5 + scatter));
      pos = (((pos + step) % 38) + 38) % 38;
      out[i] = pos;
    }
    return out;
  }
  for (let i = 0; i < numSpins; i++) out[i] = bisectLeft(cdf, nextU());
  return out;
}

function computeSessionAnalytics(spins: SpinRow[]) {
  const n = spins.length;
  const counts = new Array<number>(38).fill(0);
  const pocketsSeq: string[] = [];
  const idxSeq: number[] = [];

  const colorCounts = { red: 0, black: 0, green: 0 };
  const parityCounts = { even: 0, odd: 0, zero: 0 };
  const halfCounts = { low: 0, high: 0, zero: 0 };
  const dozenCounts = { '1st12': 0, '2nd12': 0, '3rd12': 0, zero: 0 };
  const colCounts = { col1: 0, col2: 0, col3: 0, zero: 0 };

  let totalWagered = 0;
  let totalReturn = 0;

  for (const s of spins) {
    const p = String(s.pocket);
    const idx = POCKET_TO_INDEX[p];
    counts[idx] += 1;
    pocketsSeq.push(p);
    idxSeq.push(idx);

    totalWagered += Number(s.total_wagered || 0);
    totalReturn += Number(s.total_return || 0);

    const c = getPocketColor(p);
    colorCounts[c] += 1;

    if (GREEN_NUMBERS.has(p)) {
      parityCounts.zero += 1;
      halfCounts.zero += 1;
      dozenCounts.zero += 1;
      colCounts.zero += 1;
    } else {
      parityCounts[EVEN_NUMBERS.has(p) ? 'even' : 'odd'] += 1;
      halfCounts[LOW_NUMBERS.has(p) ? 'low' : 'high'] += 1;
      if (DOZEN_1.has(p)) dozenCounts['1st12'] += 1;
      else if (DOZEN_2.has(p)) dozenCounts['2nd12'] += 1;
      else dozenCounts['3rd12'] += 1;

      if (COL_1.has(p)) colCounts.col1 += 1;
      else if (COL_2.has(p)) colCounts.col2 += 1;
      else colCounts.col3 += 1;
    }
  }

  const expected = n > 0 ? n / 38 : 0;
  const stdBin = n > 0 ? Math.sqrt(n * (1 / 38) * (37 / 38)) : 0;
  let chi2Stat = 0;
  let entropy = 0;

  const pocketStats = AMERICAN_WHEEL.map((pocket, i) => {
    const cnt = counts[i];
    const pct = n > 0 ? (cnt / n) * 100 : 0;
    const zScore = stdBin > 0 ? (cnt - expected) / stdBin : 0;
    if (expected > 0) chi2Stat += ((cnt - expected) ** 2) / expected;
    if (cnt > 0 && n > 0) {
      const prob = cnt / n;
      entropy -= prob * Math.log2(prob);
    }
    return {
      pocket,
      wheel_index: i,
      color: getPocketColor(pocket),
      count: cnt,
      frequency_pct: roundTo(pct, 3),
      expected_count: roundTo(expected, 2),
      z_score: roundTo(zScore, 3),
    };
  });

  const maxEntropy = Math.log2(38);
  const pVal = n > 0 ? chi2PValue(chi2Stat, 37) : 1.0;

  let chi2Verdict = 'Distribución consistente con rueda justa (p ≥ 0.05)';
  if (n < 38) chi2Verdict = 'Muestra pequeña (se recomiendan ≥ 190 giros para χ²)';
  else if (pVal < 0.01) chi2Verdict = 'Sesgo altamente significativo detectado (p < 0.01)';
  else if (pVal < 0.05) chi2Verdict = 'Desviación estadísticamente sospechosa (p < 0.05)';

  const sortedByCount = [...pocketStats].sort((a, b) =>
    b.count !== a.count ? b.count - a.count : a.wheel_index - b.wheel_index,
  );
  const hotNumbers = sortedByCount.slice(0, 6);
  const coldNumbers = sortedByCount.slice(-6).reverse();

  const maxStreaks = { red: 0, black: 0, green: 0, even: 0, odd: 0, no_zero: 0 };
  let curColor = '';
  let curColorLen = 0;
  let curParity = '';
  let curParityLen = 0;
  let curNoZero = 0;

  const redBlackBinary: number[] = [];
  const evenOddBinary: number[] = [];

  for (const p of pocketsSeq) {
    const c = getPocketColor(p);
    if (c === curColor) curColorLen++;
    else {
      curColor = c;
      curColorLen = 1;
    }
    if (curColorLen > maxStreaks[c]) maxStreaks[c] = curColorLen;

    if (c === 'green') {
      curNoZero = 0;
      curParity = '';
      curParityLen = 0;
    } else {
      curNoZero++;
      if (curNoZero > maxStreaks.no_zero) maxStreaks.no_zero = curNoZero;
      redBlackBinary.push(c === 'red' ? 1 : 0);
      const par = EVEN_NUMBERS.has(p) ? 'even' : 'odd';
      evenOddBinary.push(par === 'even' ? 1 : 0);
      if (par === curParity) curParityLen++;
      else {
        curParity = par;
        curParityLen = 1;
      }
      if (curParityLen > maxStreaks[par]) maxStreaks[par] = curParityLen;
    }
  }

  const octants = Array.from({ length: 8 }, (_, k) => {
    const start = Math.round((k * 38) / 8);
    const end = Math.round(((k + 1) * 38) / 8);
    const pocketsSlice = AMERICAN_WHEEL.slice(start, end);
    let secCount = 0;
    for (let i = start; i < end; i++) secCount += counts[i];
    const secExpected = n > 0 ? (n * pocketsSlice.length) / 38 : 0;
    return {
      sector: `S${k + 1}`,
      pockets: pocketsSlice,
      count: secCount,
      expected: roundTo(secExpected, 2),
      pct: roundTo(n > 0 ? (secCount / n) * 100 : 0, 2),
      theoretical_pct: roundTo((pocketsSlice.length / 38) * 100, 2),
    };
  });

  const distanceBins = new Array<number>(19).fill(0);
  for (let i = 1; i < idxSeq.length; i++) {
    const diff = Math.abs(idxSeq[i] - idxSeq[i - 1]);
    const circDist = Math.min(diff, 38 - diff);
    distanceBins[Math.min(18, circDist)] += 1;
  }

  const empiricalRtp = totalWagered > 0 ? (totalReturn / totalWagered) * 100 : 0;

  return {
    total_spins: n,
    chi_squared: roundTo(chi2Stat, 3),
    degrees_of_freedom: 37,
    p_value: roundTo(pVal, 5),
    chi2_verdict: chi2Verdict,
    shannon_entropy: roundTo(entropy, 4),
    max_entropy: roundTo(maxEntropy, 4),
    entropy_ratio_pct: roundTo(n > 0 ? (entropy / maxEntropy) * 100 : 0, 2),
    runs_red_black: waldWolfowitzRunsTest(redBlackBinary),
    runs_even_odd: waldWolfowitzRunsTest(evenOddBinary),
    max_streaks: maxStreaks,
    colors: colorCounts,
    parity: parityCounts,
    halves: halfCounts,
    dozens: dozenCounts,
    columns: colCounts,
    pockets: pocketStats,
    hot_numbers: hotNumbers,
    cold_numbers: coldNumbers,
    octants,
    distance_bins: distanceBins,
    financial: {
      total_wagered: roundTo(totalWagered, 2),
      total_return: roundTo(totalReturn, 2),
      net_profit: roundTo(totalReturn - totalWagered, 2),
      empirical_rtp_pct: roundTo(empiricalRtp, 2),
      theoretical_rtp_pct: 94.74,
      theoretical_house_edge_pct: 5.26,
    },
  };
}

function runMonteCarlo(params: Record<string, unknown>, activeConfig: TableConfig) {
  const t0 = performance.now();
  const numSpins = Math.max(500, Math.min(250_000, Math.floor(Number(params.num_spins ?? 25_000))));
  const engine = String(params.engine || activeConfig.engine || 'csprng');
  const seed = Math.floor(Number(params.seed ?? activeConfig.seed ?? 20260417));
  const betProfile = String(params.bet_profile || 'red');
  const unitBet = Math.max(1, Math.min(5000, Number(params.unit_bet ?? 10)));
  const useActiveBias = Boolean(params.use_active_bias);
  const surrenderRule = Boolean(params.surrender_rule ?? activeConfig.surrender_rule);

  const biasMap = useActiveBias ? activeConfig.bias_map : {};
  const physics = useActiveBias ? activeConfig.physics : null;

  const indices = fastBatchDraw(numSpins, engine, seed, biasMap, physics);
  const counts = new Array<number>(38).fill(0);

  let winIndices: Set<number>;
  let payoutMult: number;
  let isEvenMoney = false;
  let theoreticalRtp: number;

  if (betProfile === 'straight_17') {
    winIndices = new Set([POCKET_TO_INDEX['17']]);
    payoutMult = 36;
    theoreticalRtp = (1 / 38) * 36 * 100;
  } else if (betProfile === 'dozen1') {
    winIndices = new Set(Array.from(DOZEN_1).map((p) => POCKET_TO_INDEX[p]));
    payoutMult = 3;
    theoreticalRtp = (12 / 38) * 3 * 100;
  } else if (betProfile === 'basket') {
    winIndices = new Set(Array.from(BASKET_NUMBERS).map((p) => POCKET_TO_INDEX[p]));
    payoutMult = 7;
    theoreticalRtp = (5 / 38) * 7 * 100;
  } else {
    winIndices = new Set(Array.from(RED_NUMBERS).map((p) => POCKET_TO_INDEX[p]));
    payoutMult = 2;
    isEvenMoney = true;
    theoreticalRtp = surrenderRule ? ((18 * 2 + 2 * 0.5) / 38) * 100 : (18 / 38) * 2 * 100;
  }

  const zeroIndices = new Set([POCKET_TO_INDEX['0'], POCKET_TO_INDEX['00']]);
  const stepInterval = Math.max(1, Math.floor(numSpins / 80));
  const convergenceCurve: Array<{ spin: number; empirical_rtp: number; net_profit: number }> = [];

  let cumWagered = 0;
  let cumReturn = 0;
  let wins = 0;

  for (let i = 1; i <= numSpins; i++) {
    const idx = indices[i - 1];
    counts[idx] += 1;
    cumWagered += unitBet;
    if (winIndices.has(idx)) {
      cumReturn += unitBet * payoutMult;
      wins += 1;
    } else if (surrenderRule && isEvenMoney && zeroIndices.has(idx)) {
      cumReturn += unitBet * 0.5;
    }
    if (i % stepInterval === 0 || i === numSpins) {
      convergenceCurve.push({
        spin: i,
        empirical_rtp: roundTo((cumReturn / cumWagered) * 100, 3),
        net_profit: roundTo(cumReturn - cumWagered, 2),
      });
    }
  }

  const expected = numSpins / 38;
  const stdBin = Math.sqrt(numSpins * (1 / 38) * (37 / 38));
  let chi2Stat = 0;
  for (let i = 0; i < 38; i++) chi2Stat += ((counts[i] - expected) ** 2) / expected;
  const pVal = chi2PValue(chi2Stat, 37);

  const distribution = AMERICAN_WHEEL.map((pocket, i) => ({
    pocket,
    wheel_index: i,
    color: getPocketColor(pocket),
    count: counts[i],
    frequency_pct: roundTo((counts[i] / numSpins) * 100, 3),
    z_score: stdBin > 0 ? roundTo((counts[i] - expected) / stdBin, 2) : 0,
  }));

  const empiricalRtp = (cumReturn / cumWagered) * 100;
  let maxDev = distribution[0];
  for (const d of distribution) {
    if (Math.abs(d.z_score) > Math.abs(maxDev.z_score)) maxDev = d;
  }

  return {
    num_spins: numSpins,
    engine,
    seed,
    bet_profile: betProfile,
    unit_bet: unitBet,
    use_active_bias: useActiveBias,
    surrender_rule: surrenderRule,
    elapsed_ms: roundTo(performance.now() - t0, 1),
    empirical_rtp_pct: roundTo(empiricalRtp, 3),
    theoretical_rtp_pct: roundTo(theoreticalRtp, 3),
    empirical_house_edge_pct: roundTo(100 - empiricalRtp, 3),
    theoretical_house_edge_pct: roundTo(100 - theoreticalRtp, 3),
    win_rate_pct: roundTo((wins / numSpins) * 100, 3),
    total_wagered: roundTo(cumWagered, 2),
    total_return: roundTo(cumReturn, 2),
    net_profit: roundTo(cumReturn - cumWagered, 2),
    chi_squared: roundTo(chi2Stat, 3),
    p_value: roundTo(pVal, 5),
    most_deviant_pocket: maxDev,
    convergence_curve: convergenceCurve,
    distribution,
  };
}

const STRATEGY_LABELS: Record<string, string> = {
  flat: 'Apuesta Plana (Control)',
  martingale: 'Martingala Clásica',
  paroli: 'Martingala Inversa (Paroli)',
  fibonacci: 'Progresión Fibonacci',
  dalembert: "Sistema D'Alembert",
  labouchere: 'Cancelación Labouchère',
  james_bond: 'Sistema James Bond',
};

function simulateSingleStrategySession(
  strategy: string,
  indices: number[],
  initialBankroll: number,
  baseBet: number,
  tableMin: number,
  tableMax: number,
  stopWin: number,
  surrenderRule: boolean,
  recordCurve: boolean,
) {
  const redIdx = new Set(Array.from(RED_NUMBERS).map((p) => POCKET_TO_INDEX[p]));
  const zeroIdx = new Set([POCKET_TO_INDEX['0'], POCKET_TO_INDEX['00']]);
  const highIdx = new Set(Array.from(HIGH_NUMBERS).map((p) => POCKET_TO_INDEX[p]));
  const sixline1318 = new Set(['13', '14', '15', '16', '17', '18'].map((p) => POCKET_TO_INDEX[p]));

  let bankroll = initialBankroll;
  let peak = initialBankroll;
  let maxDrawdown = 0;
  let totalWagered = 0;
  let spinsPlayed = 0;
  let ruined = false;
  let hitTarget = false;

  let curBet = baseBet;
  let paroliStreak = 0;
  const fibSeq = [1, 1];
  let fibPos = 0;
  let dalembertUnits = 1;
  let labList = [1, 2, 3, 2, 1];

  const curve: number[] = recordCurve ? [roundTo(bankroll, 2)] : [];
  const sampleStride = Math.max(1, Math.floor(indices.length / 60));

  for (let step = 1; step <= indices.length; step++) {
    const idx = indices[step - 1];
    if (bankroll < tableMin) {
      ruined = true;
      break;
    }
    if (stopWin > 0 && bankroll >= initialBankroll + stopWin) {
      hitTarget = true;
      break;
    }

    if (strategy === 'james_bond') {
      const unit = Math.max(tableMin / 20, baseBet / 20);
      const wager = Math.min(bankroll, tableMax, roundTo(unit * 20, 2));
      if (wager < tableMin) {
        ruined = true;
        break;
      }
      const uHigh = wager * 0.7;
      const uSix = wager * 0.25;
      const uZero = wager * 0.05;
      totalWagered += wager;
      let ret = 0;
      if (highIdx.has(idx)) ret += uHigh * 2;
      else if (surrenderRule && zeroIdx.has(idx)) ret += uHigh * 0.5;
      if (sixline1318.has(idx)) ret += uSix * 6;
      if (idx === POCKET_TO_INDEX['0']) ret += uZero * 36;
      bankroll += ret - wager;
    } else {
      let desired = baseBet;
      if (strategy === 'martingale' || strategy === 'paroli') {
        desired = curBet;
      } else if (strategy === 'fibonacci') {
        while (fibSeq.length <= fibPos) {
          fibSeq.push(fibSeq[fibSeq.length - 1] + fibSeq[fibSeq.length - 2]);
        }
        desired = baseBet * fibSeq[fibPos];
      } else if (strategy === 'dalembert') {
        desired = baseBet * dalembertUnits;
      } else if (strategy === 'labouchere') {
        if (labList.length === 0) labList = [1, 2, 3, 2, 1];
        const units = labList.length === 1 ? labList[0] : labList[0] + labList[labList.length - 1];
        desired = baseBet * units;
      }

      const wager = Math.min(bankroll, tableMax, Math.max(tableMin, desired));
      if (wager < tableMin || wager <= 0) {
        ruined = true;
        break;
      }

      totalWagered += wager;
      const won = redIdx.has(idx);
      const surrendered = !won && surrenderRule && zeroIdx.has(idx);

      if (won) bankroll += wager;
      else if (surrendered) bankroll -= wager * 0.5;
      else bankroll -= wager;

      if (strategy === 'martingale') {
        curBet = won ? baseBet : Math.min(tableMax, wager * 2);
      } else if (strategy === 'paroli') {
        if (won) {
          paroliStreak += 1;
          if (paroliStreak >= 3) {
            paroliStreak = 0;
            curBet = baseBet;
          } else {
            curBet = Math.min(tableMax, wager * 2);
          }
        } else {
          paroliStreak = 0;
          curBet = baseBet;
        }
      } else if (strategy === 'fibonacci') {
        fibPos = won ? Math.max(0, fibPos - 2) : Math.min(30, fibPos + 1);
      } else if (strategy === 'dalembert') {
        dalembertUnits = won ? Math.max(1, dalembertUnits - 1) : dalembertUnits + 1;
      } else if (strategy === 'labouchere') {
        if (won) {
          labList = labList.length <= 2 ? [1, 2, 3, 2, 1] : labList.slice(1, -1);
        } else {
          const lostUnits = Math.max(1, Math.round(wager / Math.max(1, baseBet)));
          labList.push(lostUnits);
          if (labList.length > 40) labList = [1, 2, 3, 2, 1];
        }
      }
    }

    spinsPlayed = step;
    if (bankroll > peak) peak = bankroll;
    const dd = peak > 0 ? ((peak - bankroll) / peak) * 100 : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;

    if (recordCurve && (step % sampleStride === 0 || step === indices.length)) {
      curve.push(roundTo(bankroll, 2));
    }
  }

  if (bankroll < tableMin) ruined = true;
  if (recordCurve && (curve.length === 0 || curve[curve.length - 1] !== roundTo(bankroll, 2))) {
    curve.push(roundTo(bankroll, 2));
  }

  return {
    final_bankroll: roundTo(bankroll, 2),
    net_profit: roundTo(bankroll - initialBankroll, 2),
    total_wagered: roundTo(totalWagered, 2),
    max_drawdown_pct: roundTo(maxDrawdown, 2),
    spins_played: spinsPlayed,
    ruined,
    hit_target: hitTarget,
    curve,
  };
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function runStrategyBacktest(params: Record<string, unknown>, activeConfig: TableConfig) {
  const t0 = performance.now();
  const rawStrats = Array.isArray(params.strategies)
    ? params.strategies.map(String)
    : ['flat', 'martingale', 'paroli', 'fibonacci', 'dalembert', 'labouchere', 'james_bond'];
  let validStrats = rawStrats.filter((s) => s in STRATEGY_LABELS);
  if (validStrats.length === 0) validStrats = ['martingale', 'fibonacci', 'flat'];

  const initialBankroll = Math.max(50, Math.min(1_000_000, Number(params.initial_bankroll ?? 1000)));
  const baseBet = Math.max(1, Math.min(initialBankroll / 2, Number(params.base_bet ?? 10)));
  const spinsPerSession = Math.max(20, Math.min(3000, Math.floor(Number(params.spins_per_session ?? 250))));
  const numSessions = Math.max(1, Math.min(120, Math.floor(Number(params.num_sessions ?? 40))));
  const stopWin = Math.max(0, Math.min(1_000_000, Number(params.stop_win ?? 500)));
  const tableMin = Math.max(1, Number(params.table_min ?? activeConfig.table_min ?? 1));
  const tableMax = Math.max(baseBet, Number(params.table_max ?? activeConfig.table_max ?? 2000));
  const engine = String(params.engine || activeConfig.engine || 'csprng');
  const seed = Math.floor(Number(params.seed ?? activeConfig.seed ?? 20260417));
  const surrenderRule = Boolean(params.surrender_rule ?? activeConfig.surrender_rule);
  const useActiveBias = Boolean(params.use_active_bias);

  const biasMap = useActiveBias ? activeConfig.bias_map : {};
  const physics = useActiveBias ? activeConfig.physics : null;

  const allIndices = fastBatchDraw(numSessions * spinsPerSession, engine, seed, biasMap, physics);
  const chunks = Array.from({ length: numSessions }, (_, i) =>
    allIndices.slice(i * spinsPerSession, (i + 1) * spinsPerSession),
  );

  const results = validStrats.map((strat) => {
    const finals: number[] = [];
    const drawdowns: number[] = [];
    const wageredList: number[] = [];
    const spinsList: number[] = [];
    let ruins = 0;
    let targets = 0;
    let profitable = 0;
    const sampleCurves: number[][] = [];

    chunks.forEach((chunk, sIdx) => {
      const record = sIdx < 5;
      const res = simulateSingleStrategySession(
        strat,
        chunk,
        initialBankroll,
        baseBet,
        tableMin,
        tableMax,
        stopWin,
        surrenderRule,
        record,
      );
      finals.push(res.final_bankroll);
      drawdowns.push(res.max_drawdown_pct);
      wageredList.push(res.total_wagered);
      spinsList.push(res.spins_played);
      if (res.ruined) ruins++;
      if (res.hit_target) targets++;
      if (res.final_bankroll > initialBankroll) profitable++;
      if (record) sampleCurves.push(res.curve);
    });

    const avgFinal = finals.reduce((a, b) => a + b, 0) / finals.length;
    const medFinal = median(finals);
    const totalW = wageredList.reduce((a, b) => a + b, 0);
    const totalNet = finals.reduce((a, f) => a + (f - initialBankroll), 0);
    const roi = totalW > 0 ? (totalNet / totalW) * 100 : 0;

    return {
      strategy: strat,
      label: STRATEGY_LABELS[strat],
      avg_final_bankroll: roundTo(avgFinal, 2),
      median_final_bankroll: roundTo(medFinal, 2),
      best_bankroll: roundTo(Math.max(...finals), 2),
      worst_bankroll: roundTo(Math.min(...finals), 2),
      avg_net_profit: roundTo(avgFinal - initialBankroll, 2),
      roi_on_wagered_pct: roundTo(roi, 2),
      ruin_rate_pct: roundTo((ruins / numSessions) * 100, 1),
      target_hit_rate_pct: roundTo((targets / numSessions) * 100, 1),
      profitable_sessions_pct: roundTo((profitable / numSessions) * 100, 1),
      avg_max_drawdown_pct: roundTo(drawdowns.reduce((a, b) => a + b, 0) / drawdowns.length, 1),
      avg_spins_survived: roundTo(spinsList.reduce((a, b) => a + b, 0) / spinsList.length, 1),
      sample_curves: sampleCurves,
    };
  });

  return {
    initial_bankroll: initialBankroll,
    base_bet: baseBet,
    spins_per_session: spinsPerSession,
    num_sessions: numSessions,
    stop_win: stopWin,
    table_min: tableMin,
    table_max: tableMax,
    engine,
    surrender_rule: surrenderRule,
    use_active_bias: useActiveBias,
    elapsed_ms: roundTo(performance.now() - t0, 1),
    results,
  };
}

function sanitizeConfigUpdate(current: TableConfig, incoming: Record<string, unknown>): TableConfig {
  const updated: TableConfig = {
    ...current,
    physics: { ...current.physics },
    bias_map: { ...current.bias_map },
  };

  if ('engine' in incoming) {
    const eng = String(incoming.engine);
    if (eng !== 'csprng' && eng !== 'prng_mt' && eng !== 'prng_lcg' && eng !== 'physics') {
      throw new Error('Motor de simulación no reconocido.');
    }
    updated.engine = eng;
  }
  if ('seed' in incoming) {
    const seedVal = Math.floor(Number(incoming.seed));
    updated.seed = Math.max(0, Math.min(4294967295, Number.isFinite(seedVal) ? seedVal : DEFAULT_CONFIG.seed));
    updated.prng_step = 0;
  }
  if ('table_min' in incoming) {
    updated.table_min = roundTo(Math.max(1, Math.min(10000, Number(incoming.table_min))), 2);
  }
  if ('table_max' in incoming) {
    updated.table_max = roundTo(
      Math.max(updated.table_min, Math.min(250000, Number(incoming.table_max))),
      2,
    );
  }
  if ('surrender_rule' in incoming) {
    updated.surrender_rule = Boolean(incoming.surrender_rule);
  }
  if (incoming.physics && typeof incoming.physics === 'object') {
    const inP = incoming.physics as Record<string, unknown>;
    const bounds: Record<keyof PhysicsConfig, [number, number]> = {
      rotor_omega: [0.8, 6.0],
      ball_omega: [7.0, 22.0],
      track_friction: [0.6, 3.5],
      rotor_friction: [0.01, 0.4],
      drop_omega: [2.0, 6.5],
      deflector_scatter: [0.2, 6.0],
      wheel_tilt: [0.0, 1.0],
      tilt_pocket: [0, 37],
    };
    for (const [key, [lo, hi]] of Object.entries(bounds) as Array<[keyof PhysicsConfig, [number, number]]>) {
      if (key in inP) {
        const raw = Number(inP[key]);
        if (Number.isFinite(raw)) {
          const v = key === 'tilt_pocket' ? Math.floor(raw) : raw;
          updated.physics[key] = Math.max(lo, Math.min(hi, v));
        }
      }
    }
  }
  if (incoming.bias_map && typeof incoming.bias_map === 'object') {
    const cleanBias: Record<string, number> = {};
    for (const [k, mult] of Object.entries(incoming.bias_map as Record<string, unknown>)) {
      const pStr = String(k).trim();
      if (VALID_POCKETS.has(pStr)) {
        const m = roundTo(Math.max(0.1, Math.min(10.0, Number(mult))), 2);
        if (Number.isFinite(m) && Math.abs(m - 1.0) > 0.01) {
          cleanBias[pStr] = m;
        }
      }
    }
    updated.bias_map = cleanBias;
  }

  return updated;
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

class LocalJsonStore {
  private filePath: string | null = null;
  private state: PersistedState;

  constructor() {
    this.filePath = this.resolveWritablePath();
    this.state = this.loadInitialState();
  }

  private resolveWritablePath(): string | null {
    const candidates = [
      path.resolve(__dirname, 'data', 'roulette_lab_state.json'),
      path.join(os.tmpdir(), 'roulette_lab_state.json'),
    ];
    for (const p of candidates) {
      try {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        return p;
      } catch {
        // try next writable location
      }
    }
    return null;
  }

  private createFreshState(): PersistedState {
    return {
      nextSessionId: 2,
      nextSpinId: 1,
      nextExperimentId: 1,
      config: {
        ...DEFAULT_CONFIG,
        physics: { ...DEFAULT_PHYSICS },
        bias_map: {},
      },
      sessions: [
        {
          id: 1,
          name: 'Sesión Principal — Las Vegas 00',
          created_at: utcNow(),
          initial_bankroll: 2500.0,
          current_bankroll: 2500.0,
          is_active: 1,
        },
      ],
      spins: [],
      experiments: [],
    };
  }

  private loadInitialState(): PersistedState {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as PersistedState;
        if (parsed && Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
          return parsed;
        }
      } catch {
        // fallback to fresh state if corrupted
      }
    }
    const fresh = this.createFreshState();
    this.persist(fresh);
    return fresh;
  }

  private persist(next = this.state): void {
    if (!this.filePath) return;
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(next), 'utf-8');
    } catch {
      // keep running in memory if container filesystem is read-only
    }
  }

  getConfig(): TableConfig {
    return {
      ...DEFAULT_CONFIG,
      ...this.state.config,
      physics: { ...DEFAULT_PHYSICS, ...(this.state.config.physics || {}) },
      bias_map: { ...(this.state.config.bias_map || {}) },
    };
  }

  saveConfig(cfg: TableConfig): TableConfig {
    this.state.config = cfg;
    this.persist();
    return this.getConfig();
  }

  private attachSpinCount(s: SessionRow) {
    const count = this.state.spins.filter((sp) => sp.session_id === s.id).length;
    return { ...s, spin_count: count };
  }

  listSessions() {
    return [...this.state.sessions]
      .sort((a, b) => (b.is_active !== a.is_active ? b.is_active - a.is_active : b.id - a.id))
      .map((s) => this.attachSpinCount(s));
  }

  getActiveSession() {
    let active = this.state.sessions.find((s) => s.is_active === 1);
    if (!active) {
      if (this.state.sessions.length === 0) {
        return this.createSession('Sesión Principal — Las Vegas 00', 2500, true);
      }
      active = this.state.sessions[0];
      active.is_active = 1;
      this.persist();
    }
    return this.attachSpinCount(active);
  }

  createSession(name: string, initialBankroll: number, activate = true) {
    const cleanName = String(name || '').trim().slice(0, 80) || 'Sesión de Investigación';
    const bankroll = Math.max(10, Math.min(10_000_000, Number(initialBankroll) || 2500));
    if (activate) {
      for (const s of this.state.sessions) s.is_active = 0;
    }
    const row: SessionRow = {
      id: this.state.nextSessionId++,
      name: cleanName,
      created_at: utcNow(),
      initial_bankroll: bankroll,
      current_bankroll: bankroll,
      is_active: activate ? 1 : 0,
    };
    this.state.sessions.push(row);
    this.persist();
    return { ...row, spin_count: 0 };
  }

  activateSession(sessionId: number) {
    const found = this.state.sessions.find((s) => s.id === sessionId);
    if (!found) throw new Error('Sesión no encontrada.');
    for (const s of this.state.sessions) s.is_active = s.id === sessionId ? 1 : 0;
    this.persist();
    return this.attachSpinCount(found);
  }

  updateSessionBankroll(sessionId: number, newBankroll: number): void {
    const found = this.state.sessions.find((s) => s.id === sessionId);
    if (found) {
      found.current_bankroll = roundTo(Math.max(0, newBankroll), 2);
      this.persist();
    }
  }

  resetSession(sessionId: number, newBankroll: number | null, clearSpins: boolean) {
    const found = this.state.sessions.find((s) => s.id === sessionId);
    if (!found) throw new Error('Sesión no encontrada.');
    const bankroll = Math.max(
      10,
      Math.min(10_000_000, newBankroll !== null ? newBankroll : found.initial_bankroll),
    );
    found.current_bankroll = bankroll;
    if (clearSpins) {
      found.initial_bankroll = bankroll;
      this.state.spins = this.state.spins.filter((sp) => sp.session_id !== sessionId);
    }
    this.persist();
    return this.getActiveSession();
  }

  deleteSession(sessionId: number): void {
    if (this.state.sessions.length <= 1) {
      throw new Error('Debe permanecer al menos una sesión activa en el laboratorio.');
    }
    this.state.sessions = this.state.sessions.filter((s) => s.id !== sessionId);
    this.state.spins = this.state.spins.filter((sp) => sp.session_id !== sessionId);
    if (!this.state.sessions.some((s) => s.is_active === 1)) {
      this.state.sessions[this.state.sessions.length - 1].is_active = 1;
    }
    this.persist();
  }

  recordSpin(input: Omit<SpinRow, 'id' | 'spin_number' | 'created_at'>): SpinRow {
    const existing = this.state.spins.filter((sp) => sp.session_id === input.session_id);
    const spinNum = existing.length > 0 ? existing[existing.length - 1].spin_number + 1 : 1;
    const row: SpinRow = {
      ...input,
      id: this.state.nextSpinId++,
      spin_number: spinNum,
      created_at: utcNow(),
      total_wagered: roundTo(input.total_wagered, 2),
      total_return: roundTo(input.total_return, 2),
      net_profit: roundTo(input.net_profit, 2),
    };
    this.state.spins.push(row);
    // Keep total stored spins bounded for fast Cloud Run memory footprint
    if (this.state.spins.length > 25000) {
      this.state.spins = this.state.spins.slice(-20000);
    }
    this.persist();
    return row;
  }

  getSessionSpins(sessionId: number): SpinRow[] {
    return this.state.spins.filter((sp) => sp.session_id === sessionId);
  }

  saveExperiment(
    kind: string,
    title: string,
    params: Record<string, unknown>,
    summary: Record<string, unknown>,
  ): ExperimentRow {
    const row: ExperimentRow = {
      id: this.state.nextExperimentId++,
      kind,
      title: title.slice(0, 120),
      created_at: utcNow(),
      params,
      summary,
    };
    this.state.experiments.unshift(row);
    if (this.state.experiments.length > 100) {
      this.state.experiments = this.state.experiments.slice(0, 100);
    }
    this.persist();
    return row;
  }

  listExperiments(limit = 40): ExperimentRow[] {
    return this.state.experiments.slice(0, limit);
  }

  exportData(fmt: 'csv' | 'json', scope: 'spins' | 'experiments' | 'all', sessionId?: number) {
    const active = this.getActiveSession();
    const sid = sessionId || active.id;
    const spins = this.getSessionSpins(sid);
    const experiments = this.listExperiments(100);

    if (fmt === 'csv') {
      if (scope === 'experiments') {
        const lines = ['id,kind,title,created_at,params_json,summary_json'];
        for (const e of experiments) {
          lines.push(
            [
              e.id,
              e.kind,
              e.title,
              e.created_at,
              JSON.stringify(e.params),
              JSON.stringify(e.summary),
            ]
              .map(csvCell)
              .join(','),
          );
        }
        return {
          ctype: 'text/csv; charset=utf-8',
          filename: `roulette_experiments_${sid}.csv`,
          payload: lines.join('\r\n') + '\r\n',
        };
      }

      const lines = [
        'spin_number,created_at,pocket,wheel_index,color,engine,total_wagered,total_return,net_profit,deflector_index,bounce_hops',
      ];
      for (const sp of spins) {
        const kin = sp.kinematics || {};
        lines.push(
          [
            sp.spin_number,
            sp.created_at,
            sp.pocket,
            sp.wheel_index,
            sp.color,
            sp.engine,
            sp.total_wagered,
            sp.total_return,
            sp.net_profit,
            kin.deflector_index ?? '',
            kin.bounce_hops ?? '',
          ]
            .map(csvCell)
            .join(','),
        );
      }
      return {
        ctype: 'text/csv; charset=utf-8',
        filename: `roulette_spins_session_${sid}.csv`,
        payload: lines.join('\r\n') + '\r\n',
      };
    }

    const payload = {
      exported_at: utcNow(),
      session: active,
      config: this.getConfig(),
      spins: scope === 'spins' || scope === 'all' ? spins : [],
      experiments: scope === 'experiments' || scope === 'all' ? experiments : [],
    };
    return {
      ctype: 'application/json; charset=utf-8',
      filename: `roulette_lab_export_${sid}.json`,
      payload: JSON.stringify(payload, null, 2),
    };
  }
}

export function createNodeFallbackApiRouter(): Router {
  const router = express.Router();
  router.use(express.json({ limit: '2mb' }));

  const store = new LocalJsonStore();
  const sim = new NodeRouletteSim(store.getConfig());

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      runtime: `node-${process.versions.node}`,
      wheel_pockets: 38,
    });
  });

  router.get('/state', (_req, res) => {
    const session = store.getActiveSession();
    const sessions = store.listSessions();
    const config = store.getConfig();
    const allSpins = store.getSessionSpins(session.id);
    const analytics = computeSessionAnalytics(allSpins);
    res.json({
      wheel_order: AMERICAN_WHEEL,
      session,
      sessions,
      config,
      recent_spins: allSpins.slice(-50).reverse(),
      analytics,
    });
  });

  router.get('/analytics', (req, res) => {
    const sidRaw = req.query.session_id ? Number(req.query.session_id) : null;
    const sid = sidRaw && Number.isInteger(sidRaw) ? sidRaw : store.getActiveSession().id;
    const spins = store.getSessionSpins(sid);
    res.json({
      session_id: sid,
      analytics: computeSessionAnalytics(spins),
      recent_spins: spins.slice(-80).reverse(),
    });
  });

  router.get('/config', (_req, res) => {
    res.json({ config: store.getConfig() });
  });

  router.get('/experiments', (_req, res) => {
    res.json({ experiments: store.listExperiments(40) });
  });

  router.get('/export', (req, res) => {
    const fmtRaw = String(req.query.format || 'json').toLowerCase();
    const fmt: 'csv' | 'json' = fmtRaw === 'csv' ? 'csv' : 'json';
    const scopeRaw = String(req.query.scope || 'spins').toLowerCase();
    const scope: 'spins' | 'experiments' | 'all' =
      scopeRaw === 'experiments' || scopeRaw === 'all' ? scopeRaw : 'spins';
    const sidRaw = req.query.session_id ? Number(req.query.session_id) : undefined;
    const sid = sidRaw && Number.isInteger(sidRaw) && sidRaw > 0 ? sidRaw : undefined;

    const { ctype, filename, payload } = store.exportData(fmt, scope, sid);
    res.setHeader('Content-Type', ctype);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(payload);
  });

  router.post('/spin', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const session = store.getActiveSession();
      const config = store.getConfig();
      const rawBets = body.bets ?? [];
      if (!Array.isArray(rawBets)) {
        res.status(400).json({ error: "El campo 'bets' debe ser una lista." });
        return;
      }
      if (rawBets.length > 120) {
        res.status(400).json({ error: 'Demasiadas apuestas en un solo giro.' });
        return;
      }

      const totalStake = rawBets.reduce((acc, b) => acc + Number((b as Record<string, unknown>).amount || 0), 0);
      if (totalStake > session.current_bankroll + 1e-6) {
        res.status(400).json({ error: 'Saldo insuficiente para cubrir las apuestas colocadas.' });
        return;
      }

      const outcome = sim.spinOnce(config);
      if (config.engine === 'prng_mt' || config.engine === 'prng_lcg') {
        config.prng_step = outcome.prng_step;
        store.saveConfig(config);
      }

      const payout = evaluateBets(
        rawBets as Array<Record<string, unknown>>,
        outcome.pocket,
        config.table_min,
        config.table_max,
        config.surrender_rule,
      );

      const newBankroll = roundTo(session.current_bankroll + payout.net_profit, 2);
      store.updateSessionBankroll(session.id, newBankroll);

      const spinRecord = store.recordSpin({
        session_id: session.id,
        pocket: outcome.pocket,
        wheel_index: outcome.wheel_index,
        color: outcome.color,
        engine: outcome.engine,
        total_wagered: payout.total_wagered,
        total_return: payout.total_return,
        net_profit: payout.net_profit,
        bets: payout.bets,
        kinematics: outcome.kinematics,
      });

      const updatedSession = store.getActiveSession();
      const allSpins = store.getSessionSpins(updatedSession.id);
      res.json({
        spin: spinRecord,
        payout,
        session: updatedSession,
        config,
        recent_spins: allSpins.slice(-50).reverse(),
        analytics: computeSessionAnalytics(allSpins),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/quick-spins', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const count = Math.max(1, Math.min(1000, Math.floor(Number(body.count ?? 50))));
      const session = store.getActiveSession();
      const config = store.getConfig();
      let lastOutcome = sim.spinOnce(config);

      for (let i = 0; i < count; i++) {
        const outcome = i === 0 ? lastOutcome : sim.spinOnce(config);
        lastOutcome = outcome;
        store.recordSpin({
          session_id: session.id,
          pocket: outcome.pocket,
          wheel_index: outcome.wheel_index,
          color: outcome.color,
          engine: outcome.engine,
          total_wagered: 0,
          total_return: 0,
          net_profit: 0,
          bets: [],
          kinematics: outcome.kinematics,
        });
      }

      if (config.engine === 'prng_mt' || config.engine === 'prng_lcg') {
        config.prng_step = lastOutcome.prng_step;
        store.saveConfig(config);
      }

      const updatedSession = store.getActiveSession();
      const allSpins = store.getSessionSpins(updatedSession.id);
      res.json({
        added: count,
        session: updatedSession,
        recent_spins: allSpins.slice(-50).reverse(),
        analytics: computeSessionAnalytics(allSpins),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/monte-carlo', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const config = store.getConfig();
      const result = runMonteCarlo(body, config);
      const title = `Monte Carlo ${result.num_spins.toLocaleString('en-US')} giros (${result.engine.toUpperCase()})`;
      const exp = store.saveExperiment(
        'monte_carlo',
        title,
        {
          num_spins: result.num_spins,
          engine: result.engine,
          bet_profile: result.bet_profile,
          use_active_bias: result.use_active_bias,
        },
        {
          empirical_rtp_pct: result.empirical_rtp_pct,
          theoretical_rtp_pct: result.theoretical_rtp_pct,
          chi_squared: result.chi_squared,
          p_value: result.p_value,
          net_profit: result.net_profit,
          elapsed_ms: result.elapsed_ms,
        },
      );
      res.json({ result, experiment: exp });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/backtest', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const config = store.getConfig();
      const result = runStrategyBacktest(body, config);
      const title = `Backtest ${result.results.length} estrategias × ${result.num_sessions} sesiones`;
      const exp = store.saveExperiment(
        'backtest',
        title,
        {
          initial_bankroll: result.initial_bankroll,
          base_bet: result.base_bet,
          spins_per_session: result.spins_per_session,
          num_sessions: result.num_sessions,
          engine: result.engine,
        },
        {
          strategies: result.results.map((r) => ({
            label: r.label,
            avg_net_profit: r.avg_net_profit,
            ruin_rate_pct: r.ruin_rate_pct,
            roi_on_wagered_pct: r.roi_on_wagered_pct,
          })),
          elapsed_ms: result.elapsed_ms,
        },
      );
      res.json({ result, experiment: exp });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/sessions', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const name = String(body.name || 'Nueva Sesión de Estudio');
      const bankroll = Number(body.initial_bankroll ?? 2500);
      const sess = store.createSession(name, bankroll, true);
      res.status(201).json({ session: sess, sessions: store.listSessions() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/sessions/activate', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const sid = Math.floor(Number(body.session_id || 0));
      const sess = store.activateSession(sid);
      const spins = store.getSessionSpins(sess.id);
      res.json({
        session: sess,
        sessions: store.listSessions(),
        recent_spins: spins.slice(-50).reverse(),
        analytics: computeSessionAnalytics(spins),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/sessions/reset', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const sid = Math.floor(Number(body.session_id ?? store.getActiveSession().id));
      const newBankroll =
        body.bankroll !== undefined && body.bankroll !== null ? Number(body.bankroll) : null;
      const clearSpins = Boolean(body.clear_spins);
      const sess = store.resetSession(sid, newBankroll, clearSpins);
      const spins = store.getSessionSpins(sess.id);
      res.json({
        session: sess,
        sessions: store.listSessions(),
        recent_spins: spins.slice(-50).reverse(),
        analytics: computeSessionAnalytics(spins),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.put('/config', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const current = store.getConfig();
      const updated = body.reset_defaults
        ? { ...DEFAULT_CONFIG, physics: { ...DEFAULT_PHYSICS }, bias_map: {} }
        : sanitizeConfigUpdate(current, body);
      const saved = store.saveConfig(updated);
      sim.syncPrng(saved);
      res.json({ config: saved });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.delete('/sessions/:id', (req, res) => {
    try {
      const sid = Number(req.params.id);
      if (!Number.isInteger(sid)) {
        res.status(400).json({ error: 'ID de sesión no válido.' });
        return;
      }
      store.deleteSession(sid);
      const active = store.getActiveSession();
      const spins = store.getSessionSpins(active.id);
      res.json({
        session: active,
        sessions: store.listSessions(),
        recent_spins: spins.slice(-50).reverse(),
        analytics: computeSessionAnalytics(spins),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint no encontrado' });
  });

  return router;
}
