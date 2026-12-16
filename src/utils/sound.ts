/**
 * Procedural Web Audio API Engine for Roulette Lab 3D:
 * - Polyphonic clay/ceramic casino chip synthesis with stack-depth multi-impact clatter
 * - Cascade riffle (2x / Repeat) and felt sweep (Undo / Clear)
 * - Ivory ball track & wooden fret/deflector transients
 * - Optional real-time procedural casino lounge jazz background music (Rhodes + upright bass + brushes)
 */

interface ChordSpec {
  bass: number[]; // Hz (root, fifth, approach)
  voicing: number[]; // Hz (4-note jazz chord)
}

// Smooth Monte Carlo lounge ii-V-I-VI progression in C / Dm9 (~82 BPM)
const LOUNGE_PROGRESSION: ChordSpec[] = [
  // Dm9: D2 / F3, A3, C4, E4
  { bass: [73.42, 110.0, 98.0, 87.31], voicing: [174.61, 220.0, 261.63, 329.63] },
  // G13: G2 / F3, A3, B3, E4
  { bass: [98.0, 73.42, 82.41, 92.5], voicing: [174.61, 220.0, 246.94, 329.63] },
  // Cmaj9: C2 / E3, G3, B3, D4
  { bass: [65.41, 98.0, 82.41, 73.42], voicing: [164.81, 196.0, 246.94, 293.66] },
  // A7b13: A2 / G3, C#4, F4, B4
  { bass: [110.0, 82.41, 98.0, 87.31], voicing: [196.0, 277.18, 349.23, 493.88] },
  // Fmaj7: F2 / A3, C4, E4, G4
  { bass: [87.31, 130.81, 110.0, 98.0], voicing: [220.0, 261.63, 329.63, 392.0] },
  // Em7: E2 / G3, B3, D4, F#4
  { bass: [82.41, 123.47, 110.0, 98.0], voicing: [196.0, 246.94, 293.66, 369.99] },
  // Dm7: D2 / F3, A3, C4, G4
  { bass: [73.42, 110.0, 98.0, 82.41], voicing: [174.61, 220.0, 261.63, 392.0] },
  // G9sus4: G2 / F3, A3, C4, D4
  { bass: [98.0, 146.83, 123.47, 110.0], voicing: [174.61, 220.0, 261.63, 293.66] },
];

class CasinoSoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public enabled = true;
  public musicEnabled = false;
  public musicVolume = 0.35; // 0..1 user knob, scaled softly internally

  private musicTimerId: number | null = null;
  private nextBeatTime = 0;
  private currentStep = 0; // 4 beats per bar * 8 bars = 32 steps

  private ensureGraph(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;
      this.compressor.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.compressor);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.0001;
      this.musicGain.connect(this.compressor);

      // Pre-generate 1s white noise buffer reused by chip transients & lounge brushes
      const sampleRate = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sampleRate, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < sampleRate; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Explicitly unlocks Web Audio inside a user gesture (including iOS Safari silent-buffer prime)
   * and immediately fires the signature intro startup sound once the AudioContext is running.
   */
  public async unlockAndPlayIntro(): Promise<boolean> {
    if (!this.enabled) return false;
    const ctx = this.ensureGraph();
    if (!ctx) return false;

    try {
      // Prime iOS Safari / WebKit audio hardware inside the user gesture
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
    } catch {
      return false;
    }

    if (ctx.state !== 'running') return false;
    return this.playIntroStartup();
  }

  /** Synthesize one physical clay/ceramic chip impact at exact AudioContext timestamp `t`. */
  private triggerSingleClayChip(
    ctx: AudioContext,
    t: number,
    gainScale: number,
    pitchMult: number,
    pan: number,
  ): void {
    if (!this.sfxGain || !this.noiseBuffer) return;

    const outNode: AudioNode =
      typeof ctx.createStereoPanner === 'function'
        ? (() => {
            const p = ctx.createStereoPanner();
            p.pan.setValueAtTime(Math.max(-0.7, Math.min(0.7, pan)), t);
            p.connect(this.sfxGain!);
            return p;
          })()
        : this.sfxGain;

    // 1. Short felt-damped noise impulse (the tactile ceramic "tick")
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400 * pitchMult, t);
    bp.Q.setValueAtTime(2.6, t);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.24 * gainScale, t);
    nGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.018);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(outNode);
    noise.start(t, Math.random() * 0.6, 0.025);

    // 2. Polyphonic inharmonic clay-composite modal partials (real casino chip ring)
    const partials: Array<[number, number, number]> = [
      [1820 * pitchMult, 0.14 * gainScale, 0.042],
      [3180 * pitchMult, 0.11 * gainScale, 0.032],
      [4890 * pitchMult, 0.075 * gainScale, 0.024],
      [6920 * pitchMult, 0.04 * gainScale, 0.016],
    ];

    for (const [freq, amp, decay] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const jitter = 0.985 + Math.random() * 0.03;
      osc.frequency.setValueAtTime(freq * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(freq * jitter * 0.96, t + decay);
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
      osc.connect(g);
      g.connect(outNode);
      osc.start(t);
      osc.stop(t + decay + 0.005);
    }

    // 3. Soft low-mid felt thud body (gives physical weight on the baize table)
    const body = ctx.createOscillator();
    const bGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(260 * pitchMult, t);
    body.frequency.exponentialRampToValueAtTime(115, t + 0.03);
    bGain.gain.setValueAtTime(0.08 * gainScale, t);
    bGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.034);
    body.connect(bGain);
    bGain.connect(outNode);
    body.start(t);
    body.stop(t + 0.038);
  }

  /**
   * Polyphonic chip placement & stacking sound.
   * When `stackDepth > 1`, triggers micro-staggered clay-on-clay clatter voices
   * scaled by stack height and chip denomination.
   */
  public playChipStack(stackDepth = 1, denomination = 25): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Higher denomination chips sound slightly heavier/deeper
    const denomPitch =
      denomination >= 500
        ? 0.88
        : denomination >= 100
          ? 0.93
          : denomination >= 25
            ? 1.0
            : denomination >= 5
              ? 1.05
              : 1.1;

    const basePan = (Math.random() - 0.5) * 0.36;

    // Primary impact on felt or top of stack
    this.triggerSingleClayChip(ctx, now, 1.0, denomPitch, basePan);

    // Polyphonic secondary clatter voices when stacking onto existing chips
    const extraVoices = Math.min(4, Math.max(0, stackDepth - 1));
    for (let i = 1; i <= extraVoices; i++) {
      const offset = i * (0.017 + Math.random() * 0.011);
      const decayGain = Math.max(0.28, 0.72 - i * 0.14);
      const pitchShift = denomPitch * (1.03 + i * 0.045);
      this.triggerSingleClayChip(
        ctx,
        now + offset,
        decayGain,
        pitchShift,
        basePan + (Math.random() - 0.5) * 0.2,
      );
    }
  }

  /** Convenience single-chip click (e.g. picking a denomination from the rack). */
  public playChip(denomination = 25): void {
    this.playChipStack(1, denomination);
  }

  /** Polyphonic cascading chip riffle for Double (2x) or Repeat bets. */
  public playChipCascade(count = 5): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx) return;

    const now = ctx.currentTime;
    const voices = Math.max(3, Math.min(8, count));
    for (let i = 0; i < voices; i++) {
      const t = now + i * (0.026 + Math.random() * 0.012);
      const pitch = 0.94 + (i / voices) * 0.16;
      const pan = -0.35 + (i / Math.max(1, voices - 1)) * 0.7;
      this.triggerSingleClayChip(ctx, t, 0.78 - i * 0.04, pitch, pan);
    }
  }

  /** Soft felt sweep & gather clack when clearing or undoing bets. */
  public playChipSweep(): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(900, now);
    lp.frequency.exponentialRampToValueAtTime(420, now + 0.14);
    lp.Q.setValueAtTime(1.1, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, 0.1, 0.18);

    // Soft double chip settle in the tray
    this.triggerSingleClayChip(ctx, now + 0.055, 0.45, 0.92, -0.2);
    this.triggerSingleClayChip(ctx, now + 0.088, 0.35, 0.98, 0.15);
  }

  /** Realistic ivory ball impact tick on wooden track / metallic diamond / brass fret. */
  public playBallTick(intensity = 0.6): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const clamped = Math.max(0.1, Math.min(1.0, intensity));

    // Ivory primary resonant knock
    const osc1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(1280 + clamped * 680, now);
    osc1.frequency.exponentialRampToValueAtTime(480, now + 0.024);
    g1.gain.setValueAtTime(0.065 * clamped, now);
    g1.gain.exponentialRampToValueAtTime(0.0008, now + 0.028);
    osc1.connect(g1);
    g1.connect(this.sfxGain);
    osc1.start(now);
    osc1.stop(now + 0.032);

    // Metallic fret harmonic overtone
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(2950 + clamped * 900, now);
    osc2.frequency.exponentialRampToValueAtTime(1900, now + 0.014);
    g2.gain.setValueAtTime(0.025 * clamped, now);
    g2.gain.exponentialRampToValueAtTime(0.0006, now + 0.016);
    osc2.connect(g2);
    g2.connect(this.sfxGain);
    osc2.start(now);
    osc2.stop(now + 0.02);
  }

  /** Polyphonic harmonic resolution chime on spin settlement. */
  public playSettle(won: boolean): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const notes = won ? [523.25, 659.25, 783.99, 987.77, 1174.66] : [349.23, 311.13];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      const hGain = ctx.createGain();
      osc.type = 'sine';
      harmonic.type = 'triangle';
      const t = now + idx * (won ? 0.058 : 0.085);
      osc.frequency.setValueAtTime(freq, t);
      harmonic.frequency.setValueAtTime(freq * 2, t);
      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.linearRampToValueAtTime(won ? 0.068 : 0.042, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0006, t + (won ? 0.45 : 0.3));
      hGain.gain.setValueAtTime(won ? 0.016 : 0.005, t);
      hGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
      osc.connect(gain);
      harmonic.connect(hGain);
      hGain.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      harmonic.start(t);
      osc.stop(t + 0.48);
      harmonic.stop(t + 0.2);
    });

    // Subtle celebratory chip payout clink when winning
    if (won) {
      this.triggerSingleClayChip(ctx, now + 0.24, 0.45, 1.06, -0.22);
      this.triggerSingleClayChip(ctx, now + 0.295, 0.36, 1.12, 0.2);
    }
  }

  /**
   * Signature luxury loading sound ("Sonido de carga elegante"):
   * - Velvety obsidian low-frequency swell (D2 + A2) with smooth lowpass bloom
   * - Precision mechanical brass roulette rotor calibration ticks (stereo panned)
   * - Warm gilded Dmaj9 crystalline arpeggio resolving cleanly on title reveal
   * Returns `true` if audio started immediately, or `false` if browser autoplay suspended it.
   */
  public playIntroStartup(): boolean {
    if (!this.enabled) return false;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return false;
    if (ctx.state !== 'running') return false;

    const now = ctx.currentTime + 0.025;

    // 1. Warm obsidian velvet pad swell (D2 + A2 + F#3)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(160, now);
    padFilter.frequency.exponentialRampToValueAtTime(1050, now + 0.95);
    padFilter.frequency.exponentialRampToValueAtTime(340, now + 1.85);
    padFilter.Q.setValueAtTime(1.2, now);
    padFilter.connect(this.sfxGain);

    const padFreqs = [73.42, 110.0, 146.83];
    padFreqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.0005, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.11 : 0.052, now + 0.52);
      g.gain.exponentialRampToValueAtTime(0.0006, now + 1.9);
      osc.connect(g);
      g.connect(padFilter);
      osc.start(now);
      osc.stop(now + 1.95);
    });

    // 2. Silky ascending air-veil shimmer sweep
    const sweepSrc = ctx.createBufferSource();
    sweepSrc.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.85);
    bp.frequency.exponentialRampToValueAtTime(900, now + 1.35);
    bp.Q.setValueAtTime(2.4, now);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0005, now);
    sGain.gain.linearRampToValueAtTime(0.038, now + 0.45);
    sGain.gain.exponentialRampToValueAtTime(0.0005, now + 1.4);
    sweepSrc.connect(bp);
    bp.connect(sGain);
    sGain.connect(this.sfxGain);
    sweepSrc.start(now, 0.05, 1.45);

    // 3. Precision mechanical brass turret ticks (accelerating then settling)
    const tickTimes = [0.12, 0.24, 0.34, 0.43, 0.53, 0.65];
    tickTimes.forEach((offset, idx) => {
      const t = now + offset;
      const pan = -0.35 + (idx / (tickTimes.length - 1)) * 0.7;
      const out: AudioNode =
        typeof ctx.createStereoPanner === 'function'
          ? (() => {
              const p = ctx.createStereoPanner();
              p.pan.setValueAtTime(pan, t);
              p.connect(this.sfxGain!);
              return p;
            })()
          : this.sfxGain!;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1950 + idx * 140, t);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.018);
      g.gain.setValueAtTime(0.022 + idx * 0.004, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.022);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.026);
    });

    // 4. Gilded Dmaj9 harmonic signature chime (D4, A4, C#5, E5, F#5)
    const chimeNotes: Array<[number, number, number]> = [
      [293.66, 0.42, -0.32],
      [440.0, 0.54, -0.15],
      [554.37, 0.66, 0.04],
      [659.25, 0.78, 0.2],
      [739.99, 0.92, 0.34],
    ];
    chimeNotes.forEach(([freq, offset, pan]) => {
      const t = now + offset;
      const out: AudioNode =
        typeof ctx.createStereoPanner === 'function'
          ? (() => {
              const p = ctx.createStereoPanner();
              p.pan.setValueAtTime(pan, t);
              p.connect(this.sfxGain!);
              return p;
            })()
          : this.sfxGain!;

      const fundamental = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const fg = ctx.createGain();
      const og = ctx.createGain();

      fundamental.type = 'sine';
      fundamental.frequency.setValueAtTime(freq, t);
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2.0, t);

      fg.gain.setValueAtTime(0.0005, t);
      fg.gain.linearRampToValueAtTime(0.068, t + 0.022);
      fg.gain.exponentialRampToValueAtTime(0.0005, t + 0.95);

      og.gain.setValueAtTime(0.0005, t);
      og.gain.linearRampToValueAtTime(0.018, t + 0.014);
      og.gain.exponentialRampToValueAtTime(0.0005, t + 0.36);

      fundamental.connect(fg);
      overtone.connect(og);
      fg.connect(out);
      og.connect(out);

      fundamental.start(t);
      overtone.start(t);
      fundamental.stop(t + 1.0);
      overtone.stop(t + 0.4);
    });

    return true;
  }

  /** Smooth velvet curtain-lift chord when entering the 3D table from the intro splash. */
  public playIntroReveal(): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    // Soft air release
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(1250, now);
    lp.frequency.exponentialRampToValueAtTime(380, now + 0.28);
    lp.Q.setValueAtTime(1.5, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0005, now);
    ng.gain.linearRampToValueAtTime(0.036, now + 0.05);
    ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.3);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(now, 0.2, 0.32);

    // Warm golden two-note chord (A4 + E5)
    [440.0, 659.25].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.045;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(0.052, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.48);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  /** Authentic croupier wheel flick & ivory ball launch impulse when pressing "Girar Rueda". */
  public playWheelLaunch(): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Woody mahogany air whoosh
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340, now);
    bp.frequency.exponentialRampToValueAtTime(1220, now + 0.16);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.42);
    bp.Q.setValueAtTime(1.8, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.095, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.44);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, 0.15, 0.46);

    // 2. Crisp brass turret release + ivory ball drop onto outer rim
    const flick = ctx.createOscillator();
    const fg = ctx.createGain();
    flick.type = 'triangle';
    flick.frequency.setValueAtTime(520, now);
    flick.frequency.exponentialRampToValueAtTime(185, now + 0.09);
    fg.gain.setValueAtTime(0.08, now);
    fg.gain.exponentialRampToValueAtTime(0.0008, now + 0.1);
    flick.connect(fg);
    fg.connect(this.sfxGain);
    flick.start(now);
    flick.stop(now + 0.11);

    // Ivory contact double-tap as the ball catches the ball track
    this.playBallTickAt(ctx, now + 0.08, 0.55);
    this.playBallTickAt(ctx, now + 0.145, 0.35);
  }

  private playBallTickAt(ctx: AudioContext, t: number, intensity: number): void {
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1320 + intensity * 620, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.022);
    g.gain.setValueAtTime(0.055 * intensity, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.025);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.028);
  }

  /** Refined walnut-and-brass micro-detent click for navigation tabs and secondary buttons. */
  public playTabSwitch(): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.022);
    g.gain.setValueAtTime(0.032, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.025);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.028);

    const over = ctx.createOscillator();
    const og = ctx.createGain();
    over.type = 'triangle';
    over.frequency.setValueAtTime(2200, now);
    og.gain.setValueAtTime(0.011, now);
    og.gain.exponentialRampToValueAtTime(0.0005, now + 0.012);
    over.connect(og);
    og.connect(this.sfxGain);
    over.start(now);
    over.stop(now + 0.015);
  }

  /** Silky optical-glide whoosh for 3D camera presets and betting dock collapse/expand. */
  public playCameraWhoosh(): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(1650, now + 0.09);
    bp.frequency.exponentialRampToValueAtTime(640, now + 0.19);
    bp.Q.setValueAtTime(2.2, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0008, now);
    g.gain.linearRampToValueAtTime(0.042, now + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.2);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, 0.3, 0.22);

    const chime = ctx.createOscillator();
    const cg = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(740, now);
    chime.frequency.exponentialRampToValueAtTime(880, now + 0.08);
    cg.gain.setValueAtTime(0.016, now);
    cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);
    chime.connect(cg);
    cg.connect(this.sfxGain);
    chime.start(now);
    chime.stop(now + 0.12);
  }

  /** Delicate ascending/descending glass-marimba tap for drawers, menus, and guided tour steps. */
  public playPanelToggle(open = true): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const pair = open ? [523.25, 659.25] : [587.33, 440.0];
    pair.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.036;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(0.028, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.11);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  /** Precision mechanical toggle switch click (active = crisp high pitch, inactive = soft low). */
  public playToggle(active: boolean): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(active ? 1180 : 680, now);
    osc.frequency.exponentialRampToValueAtTime(active ? 1480 : 490, now + 0.028);
    g.gain.setValueAtTime(0.032, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.034);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.038);
  }

  /** Warm executive two-note confirmation chime for saved settings, completed runs, and exports. */
  public playSuccess(): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const notes = [587.33, 880.0]; // D5 -> A5 (pure fifth)
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.068;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(0.048, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.28);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Dignified muted mahogany double-knock for validation errors or insufficient funds. */
  public playError(): void {
    if (!this.enabled) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    [220, 175].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.075;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.82, t + 0.06);
      g.gain.setValueAtTime(0.045, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.075);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.08);
    });
  }

  // ---------------------------------------------------------------------------
  // Optional Procedural Casino Lounge Background Music
  // ---------------------------------------------------------------------------

  public setMusicEnabled(enable: boolean): void {
    this.musicEnabled = enable;
    if (enable) {
      this.startMusic();
    } else {
      this.stopMusic();
    }
  }

  public setMusicVolume(vol: number): void {
    this.musicVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.musicGain && this.musicEnabled) {
      const target = Math.max(0.0001, this.musicVolume * 0.42);
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  private startMusic(): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.musicGain) return;

    const now = ctx.currentTime;
    const target = Math.max(0.0001, this.musicVolume * 0.42);
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(Math.max(0.0001, this.musicGain.gain.value), now);
    this.musicGain.gain.exponentialRampToValueAtTime(target, now + 0.65);

    if (this.musicTimerId !== null) return;
    this.nextBeatTime = now + 0.08;
    const beatDur = 60 / 82; // 82 BPM relaxed lounge tempo

    const schedule = () => {
      if (!this.musicEnabled || !this.ctx) return;
      while (this.nextBeatTime < this.ctx.currentTime + 0.35) {
        this.scheduleLoungeBeat(this.ctx, this.currentStep, this.nextBeatTime, beatDur);
        this.nextBeatTime += beatDur;
        this.currentStep = (this.currentStep + 1) % (LOUNGE_PROGRESSION.length * 4);
      }
    };

    schedule();
    this.musicTimerId = window.setInterval(schedule, 120);
  }

  private stopMusic(): void {
    if (this.musicTimerId !== null) {
      clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
    if (this.ctx && this.musicGain) {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(0.0001, now, 0.12);
    }
  }

  private scheduleLoungeBeat(
    ctx: AudioContext,
    step: number,
    time: number,
    beatDur: number,
  ): void {
    if (!this.musicGain) return;

    const barIdx = Math.floor(step / 4) % LOUNGE_PROGRESSION.length;
    const beatInBar = step % 4;
    const chord = LOUNGE_PROGRESSION[barIdx];

    // 1. Warm Rhodes-style electric piano chord on beat 0 and gentle syncopated comp on beat 2.5
    if (beatInBar === 0) {
      this.playRhodesChord(ctx, chord.voicing, time, beatDur * 3.4, 0.14);
    } else if (beatInBar === 2) {
      this.playRhodesChord(ctx, chord.voicing.slice(1), time + beatDur * 0.62, beatDur * 1.15, 0.075);
    }

    // 2. Soft plucked upright bass walking subtly through each bar
    const bassFreq = chord.bass[beatInBar];
    if (bassFreq) {
      this.playUprightBass(ctx, bassFreq, time, beatDur * 0.85, beatInBar === 0 ? 0.24 : 0.16);
    }

    // 3. Delicate brushed cymbal / shaker pulse on beats 1 & 3 (with slight swing)
    if (beatInBar === 1 || beatInBar === 3) {
      this.playSoftBrush(ctx, time, 0.045);
      this.playSoftBrush(ctx, time + beatDur * 0.66, 0.025);
    }
  }

  private playRhodesChord(
    ctx: AudioContext,
    freqs: number[],
    time: number,
    duration: number,
    amp: number,
  ): void {
    if (!this.musicGain) return;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1450, time);
    lp.frequency.exponentialRampToValueAtTime(620, time + duration);
    lp.connect(this.musicGain);

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const tine = ctx.createOscillator();
      const g = ctx.createGain();
      const tStart = time + idx * 0.018; // soft arpeggiated piano roll

      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, tStart);
      tine.type = 'triangle';
      tine.frequency.setValueAtTime(f * 2.0, tStart);

      const tineGain = ctx.createGain();
      tineGain.gain.setValueAtTime(0.18, tStart);
      tineGain.gain.exponentialRampToValueAtTime(0.001, tStart + 0.18);

      g.gain.setValueAtTime(0.0001, tStart);
      g.gain.linearRampToValueAtTime(amp / freqs.length, tStart + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0008, tStart + duration);

      osc.connect(g);
      tine.connect(tineGain);
      tineGain.connect(g);
      g.connect(lp);

      osc.start(tStart);
      tine.start(tStart);
      osc.stop(tStart + duration + 0.05);
      tine.stop(tStart + 0.22);
    });
  }

  private playUprightBass(
    ctx: AudioContext,
    freq: number,
    time: number,
    duration: number,
    amp: number,
  ): void {
    if (!this.musicGain) return;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, time);

    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(amp, time + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0008, time + duration);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.musicGain);

    osc.start(time);
    osc.stop(time + duration + 0.04);
  }

  private playSoftBrush(ctx: AudioContext, time: number, amp: number): void {
    if (!this.musicGain || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(5200, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(amp, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0005, time + 0.095);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.musicGain);
    src.start(time, Math.random() * 0.5, 0.11);
  }
}

export const soundEngine = new CasinoSoundEngine();
