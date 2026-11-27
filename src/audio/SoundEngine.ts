/**
 * NucleonWeb RBMK-1000 procedural control-room sound engine.
 *
 * No speech, samples, external assets, or TTS are used. Every sound is synthesized
 * with Web Audio oscillators and/or generated noise buffers.
 *
 * Routing:
 *
 *   per-sound gain ─┬─ dry gain ─────────────────┐
 *                   │                            ├─ master gain ─ destination
 *                   └─ convolver (concrete room) ─ wet gain ─────┘
 *
 * Every sound has its own gain node and is sent in parallel to the dry path and
 * the convolver wet path. `setReverbMix()` controls dry/wet balance while
 * `setVolume()` controls final master volume.
 */

export type SoundType =
  | 'hum'
  | 'turbine'
  | 'click'
  | 'relay'
  | 'servo'
  | 'geiger'
  | 'klaxon';

export const SOUND_TYPES: readonly SoundType[] = [
  'hum',
  'turbine',
  'click',
  'relay',
  'servo',
  'geiger',
  'klaxon',
];

export const DEFAULT_SOUND_VOLUMES: Readonly<Record<SoundType, number>> = {
  hum: 0.12,
  turbine: 0.22,
  click: 0.5,
  relay: 0.55,
  servo: 0.35,
  geiger: 0.6,
  klaxon: 0.45,
};

// 50 Hz mains/electrical hum.
const HUM_FREQUENCY_HZ = 50;

// RPM-scaled turbine drone. Frequency = base + RPM * per-RPM scale.
const TURBINE_BASE_FREQUENCY_HZ = 24;
const TURBINE_FREQUENCY_PER_RPM = 0.045;
const TURBINE_MIN_RPM = 0;
const TURBINE_MAX_RPM = 3000;
const TURBINE_BANDPASS_Q = 6;

// Metallic switch clicks.
const CLICK_DURATION_SECONDS = 0.035;
const CLICK_FILTER_FREQUENCY_HZ = 1800;
const CLICK_PEAK = 0.85;

// Relay clack: two short noise bursts.
const RELAY_BURST_DURATION_SECONDS = 0.018;
const RELAY_GAP_SECONDS = 0.012;
const RELAY_FILTER_FREQUENCY_HZ = 1200;
const RELAY_PEAK = 0.8;

// Servo whirr: filtered noise with a bandpass sweep.
const SERVO_DURATION_SECONDS = 0.45;
const SERVO_START_FREQUENCY_HZ = 250;
const SERVO_END_FREQUENCY_HZ = 2400;
const SERVO_BANDPASS_Q = 4;
const SERVO_PEAK = 0.45;

// Geiger ticks. Silent at/below threshold; only scheduled when cps > threshold.
const GEIGER_TICK_DURATION_SECONDS = 0.012;
const GEIGER_FILTER_FREQUENCY_HZ = 4000;
const GEIGER_PEAK = 0.7;
const DEFAULT_GEIGER_THRESHOLD = 0;

// Soviet two-tone warning klaxon.
const KLAXON_HIGH_FREQUENCY_HZ = 880;
const KLAXON_LOW_FREQUENCY_HZ = 440;
const KLAXON_HALF_PERIOD_SECONDS = 0.25;

// Concrete-room reverb generated impulse response.
const REVERB_DURATION_SECONDS = 1.1;
const REVERB_DECAY_SECONDS = 0.48;
const REVERB_LOWPASS_CUTOFF_HZ = 1800;
const DEFAULT_REVERB_MIX = 0.28;
const DEFAULT_MASTER_VOLUME = 0.85;

const NOISE_BUFFER_SECONDS = 1;

const clamp01 = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
};

const clampRange = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
};

const safeStop = (source: OscillatorNode | AudioBufferSourceNode, when = 0): void => {
  try {
    source.stop(when);
  } catch {
    // Already stopped, never started, or context closed. Stopping is idempotent.
  }
};

interface NoiseBurstOptions {
  /** Burst length in seconds. */
  duration?: number;
  /** Delay before the burst starts, in seconds. */
  delay?: number;
  /** Filter type for the metallic/concrete noise color. */
  filterType?: BiquadFilterType;
  /** Filter center/cutoff frequency in Hz. */
  filterFrequency?: number;
  /** Filter Q. */
  filterQ?: number;
  /** Peak envelope gain. */
  peak?: number;
  /** Attack time in seconds. */
  attack?: number;
}

export class SoundEngine {
  private context: AudioContext | null = null;

  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private soundGains = new Map<SoundType, GainNode>();
  private oneShotSources = new Map<SoundType, Set<AudioBufferSourceNode>>();
  private soundVolumes: Record<SoundType, number> = { ...DEFAULT_SOUND_VOLUMES };

  // Sustained sounds.
  private humOscillator: OscillatorNode | null = null;
  private humOscillator2: OscillatorNode | null = null; // 100 Hz harmonic
  private turbineOscillator: OscillatorNode | null = null;
  private turbineFilter: BiquadFilterNode | null = null;
  private klaxonOscillator: OscillatorNode | null = null;
  private klaxonTimer: ReturnType<typeof setInterval> | null = null;
  private klaxonPhase = 0;

  // Geiger scheduling.
  private geigerTimer: ReturnType<typeof setTimeout> | null = null;
  private geigerActive = false;
  private geigerCps = 0;

  /** Geiger threshold. Ticks are produced only while cps > geigerThreshold. */
  public geigerThreshold = DEFAULT_GEIGER_THRESHOLD;

  /** Current RPM used for turbine drone scaling. */
  public turbineRpm = 0;

  /** Current hum intensity (0..1), scaled with plant activity. */
  public humIntensity = 0.15;

  private masterVolume = DEFAULT_MASTER_VOLUME;
  private reverbMix = DEFAULT_REVERB_MIX;

  public static readonly HUM_FREQUENCY_HZ = HUM_FREQUENCY_HZ;
  public static readonly REVERB_DURATION_SECONDS = REVERB_DURATION_SECONDS;
  public static readonly DEFAULT_GEIGER_THRESHOLD = DEFAULT_GEIGER_THRESHOLD;
  public static readonly KLAXON_HIGH_FREQUENCY_HZ = KLAXON_HIGH_FREQUENCY_HZ;
  public static readonly KLAXON_LOW_FREQUENCY_HZ = KLAXON_LOW_FREQUENCY_HZ;

  /**
   * Create/resume the AudioContext and build the dry/wet graph.
   * Safe to call repeatedly. Call from a user gesture in browsers that gate audio.
   */
  public async init(): Promise<void> {
    if (this.context) {
      await this.resume();
      return;
    }

    const scope = globalThis as typeof globalThis & {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };

    const AudioContextCtor = scope.AudioContext ?? scope.webkitAudioContext;
    if (!AudioContextCtor) {
      throw new Error('Web Audio API is not available in this environment.');
    }

    const ctx = new AudioContextCtor();
    this.context = ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;
    this.masterGain.connect(ctx.destination);

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1 - this.reverbMix;
    this.dryGain.connect(this.masterGain);

    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = this.reverbMix;
    this.wetGain.connect(this.masterGain);

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this.createConcreteRoomImpulseResponse(ctx);
    this.convolver.connect(this.wetGain);

    this.noiseBuffer = this.createNoiseBuffer(ctx, NOISE_BUFFER_SECONDS);

    for (const sound of SOUND_TYPES) {
      const gain = ctx.createGain();
      gain.gain.value = this.soundVolumes[sound];
      gain.connect(this.dryGain);
      gain.connect(this.convolver);
      this.soundGains.set(sound, gain);
      this.oneShotSources.set(sound, new Set<AudioBufferSourceNode>());
    }

    // Start the background hum automatically (procedural room hum)
    this.playHum();

    await this.resume();
  }

  /** Resume a suspended/interrupted AudioContext. */
  public async resume(): Promise<void> {
    const ctx = this.context;
    if (!ctx) return;
    try {
      await ctx.resume();
    } catch {
      // Autoplay policies may reject until a user gesture; graph remains usable.
    }
  }

  /** Whether `init()` has successfully created an AudioContext. */
  public isInitialized(): boolean {
    return this.context !== null;
  }

  /** Underlying AudioContext, if initialized. */
  public get audioContext(): AudioContext | null {
    return this.context;
  }

  // ---------------------------------------------------------------------------
  // Sounds
  // ---------------------------------------------------------------------------

  /** Start sustained 50 Hz electrical hum. No-op if already running. */
  public playHum(): void {
    const ctx = this.context;
    const output = this.getSoundGain('hum');
    if (!ctx || !output || this.humOscillator) return;

    // Primary 50 Hz fundamental
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = HUM_FREQUENCY_HZ;
    osc1.connect(output);

    // 100 Hz harmonic for richer tone
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = HUM_FREQUENCY_HZ * 2;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.5;
    osc2.connect(osc2Gain);
    osc2Gain.connect(output);

    osc1.start();
    osc2.start();

    this.humOscillator = osc1;
    this.humOscillator2 = osc2;
  }

  /** Stop sustained 50 Hz hum. */
  public stopHum(): void {
    if (!this.humOscillator) return;
    safeStop(this.humOscillator);
    this.humOscillator.disconnect();
    this.humOscillator = null;
    if (this.humOscillator2) {
      safeStop(this.humOscillator2);
      this.humOscillator2.disconnect();
      this.humOscillator2 = null;
    }
  }

  /**
   * Start or update RPM-scaled turbine drone.
   * Oscillator frequency scales with RPM and is bandpass filtered.
   */
  public playTurbine(rpm: number): void {
    const ctx = this.context;
    const output = this.getSoundGain('turbine');
    if (!ctx || !output) return;

    const clampedRpm = clampRange(rpm, TURBINE_MIN_RPM, TURBINE_MAX_RPM);
    this.turbineRpm = clampedRpm;
    const frequency = this.turbineFrequency(clampedRpm);

    if (!this.turbineOscillator || !this.turbineFilter) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = TURBINE_BANDPASS_Q;

      osc.connect(filter);
      filter.connect(output);
      osc.start();

      this.turbineOscillator = osc;
      this.turbineFilter = filter;
      return;
    }

    const now = ctx.currentTime;
    this.turbineOscillator.frequency.setTargetAtTime(frequency, now, 0.04);
    this.turbineFilter.frequency.setTargetAtTime(frequency, now, 0.04);
  }

  /** Stop turbine drone. */
  public stopTurbine(): void {
    if (this.turbineOscillator) {
      safeStop(this.turbineOscillator);
      this.turbineOscillator.disconnect();
      this.turbineOscillator = null;
    }
    if (this.turbineFilter) {
      this.turbineFilter.disconnect();
      this.turbineFilter = null;
    }
  }

  /** Turbine oscillator frequency in Hz for a given RPM. */
  public turbineFrequency(rpm: number): number {
    const clampedRpm = clampRange(rpm, TURBINE_MIN_RPM, TURBINE_MAX_RPM);
    return TURBINE_BASE_FREQUENCY_HZ + clampedRpm * TURBINE_FREQUENCY_PER_RPM;
  }

  /** Metallic switch click: short noise burst with envelope. */
  public playClick(): void {
    this.emitNoiseBurst('click', {
      duration: CLICK_DURATION_SECONDS,
      filterType: 'highpass',
      filterFrequency: CLICK_FILTER_FREQUENCY_HZ,
      filterQ: 1,
      peak: CLICK_PEAK,
      attack: 0.001,
    });
  }

  /** Stop any currently sounding switch clicks. */
  public stopClick(): void {
    this.stopOneShots('click');
  }

  /** Relay clack: two short noise bursts. */
  public playRelay(): void {
    this.emitNoiseBurst('relay', {
      duration: RELAY_BURST_DURATION_SECONDS,
      filterType: 'bandpass',
      filterFrequency: RELAY_FILTER_FREQUENCY_HZ,
      filterQ: 0.8,
      peak: RELAY_PEAK,
      attack: 0.001,
    });

    this.emitNoiseBurst('relay', {
      duration: RELAY_BURST_DURATION_SECONDS,
      delay: RELAY_GAP_SECONDS,
      filterType: 'bandpass',
      filterFrequency: RELAY_FILTER_FREQUENCY_HZ,
      filterQ: 0.8,
      peak: RELAY_PEAK * 0.9,
      attack: 0.001,
    });
  }

  /** Stop any currently sounding relay clacks. */
  public stopRelay(): void {
    this.stopOneShots('relay');
  }

  /** Servo whirr: filtered noise sweep. */
  public playServo(durationSeconds = SERVO_DURATION_SECONDS): void {
    const ctx = this.context;
    const output = this.getSoundGain('servo');
    if (!ctx || !output || !this.noiseBuffer) return;

    const duration = clampRange(durationSeconds, 0.05, 5);
    const start = ctx.currentTime;

    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = false;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = SERVO_START_FREQUENCY_HZ;
    filter.Q.value = SERVO_BANDPASS_Q;

    const env = ctx.createGain();
    env.gain.value = 0;

    source.connect(filter);
    filter.connect(env);
    env.connect(output);

    filter.frequency.setValueAtTime(SERVO_START_FREQUENCY_HZ, start);
    filter.frequency.linearRampToValueAtTime(SERVO_END_FREQUENCY_HZ, start + duration);

    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(SERVO_PEAK, start + Math.min(0.03, duration * 0.2));
    env.gain.linearRampToValueAtTime(SERVO_PEAK * 0.8, start + duration * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    this.registerOneShot('servo', source);
    source.start(start);
    source.stop(start + duration + 0.02);

    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      env.disconnect();
      this.removeOneShot('servo', source);
    };
  }

  /** Stop any currently sounding servo whirrs. */
  public stopServo(): void {
    this.stopOneShots('servo');
  }

  /**
   * Geiger ticks.
   *
   * Silent below criticality: no ticks unless cps > geigerThreshold and cps > 0.
   * Tick timing is Poisson distributed with mean rate `cps` ticks/second.
   */
  public playGeiger(cps: number): void {
    const ctx = this.context;
    if (!ctx) return;

    if (!Number.isFinite(cps) || cps <= 0 || cps <= this.geigerThreshold) {
      this.stopGeiger();
      return;
    }

    this.geigerCps = cps;
    this.geigerActive = true;
    this.restartGeigerScheduling();
  }

  /** Stop Geiger scheduling and any currently sounding ticks. */
  public stopGeiger(): void {
    this.geigerActive = false;
    this.geigerCps = 0;
    this.clearGeigerTimer();
    this.stopOneShots('geiger');
  }

  /** Set criticality threshold. Geiger is silent unless cps > threshold. */
  public setGeigerThreshold(threshold: number): void {
    this.geigerThreshold = Number.isFinite(threshold) ? Math.max(0, threshold) : DEFAULT_GEIGER_THRESHOLD;
    if (this.geigerActive && this.geigerCps <= this.geigerThreshold) {
      this.stopGeiger();
    }
  }

  /** Start two-tone Soviet warning klaxon. */
  public playKlaxon(): void {
    const ctx = this.context;
    const output = this.getSoundGain('klaxon');
    if (!ctx || !output || this.klaxonOscillator) return;

    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = KLAXON_LOW_FREQUENCY_HZ;
    osc.connect(output);
    osc.start();

    this.klaxonOscillator = osc;
    this.klaxonPhase = 0;

    this.klaxonTimer = setInterval(() => {
      const activeCtx = this.context;
      const klaxon = this.klaxonOscillator;
      if (!activeCtx || !klaxon) return;

      this.klaxonPhase = 1 - this.klaxonPhase;
      const frequency =
        this.klaxonPhase === 0 ? KLAXON_LOW_FREQUENCY_HZ : KLAXON_HIGH_FREQUENCY_HZ;
      klaxon.frequency.setValueAtTime(frequency, activeCtx.currentTime);
    }, KLAXON_HALF_PERIOD_SECONDS * 1000);
  }

  /** Stop two-tone klaxon. */
  public stopKlaxon(): void {
    if (this.klaxonTimer !== null) {
      clearInterval(this.klaxonTimer);
      this.klaxonTimer = null;
    }
    if (this.klaxonOscillator) {
      safeStop(this.klaxonOscillator);
      this.klaxonOscillator.disconnect();
      this.klaxonOscillator = null;
    }
    this.klaxonPhase = 0;
  }

  /** Stop every sound: sustained, scheduled, and one-shot. Does not close AudioContext. */
  public stopAll(): void {
    this.stopHum();
    this.stopTurbine();
    this.stopKlaxon();
    this.stopGeiger();

    for (const sound of SOUND_TYPES) {
      this.stopOneShots(sound);
    }
  }

  // ---------------------------------------------------------------------------
  // Mixing / volume
  // ---------------------------------------------------------------------------

  /** Set final master volume, 0..1. */
  public setVolume(volume: number): void {
    this.masterVolume = clamp01(volume);
    this.applyMasterVolume();
  }

  /** Alias for setVolume(). */
  public setMasterVolume(volume: number): void {
    this.setVolume(volume);
  }

  /** Current master volume, 0..1. */
  public getVolume(): number {
    return this.masterVolume;
  }

  /** Set independent volume for one sound type, 0..1. */
  public setSoundVolume(sound: SoundType, volume: number): void {
    const clamped = clamp01(volume);
    this.soundVolumes[sound] = clamped;
    const gain = this.soundGains.get(sound);
    if (gain) {
      gain.gain.value = clamped;
    }
  }

  /** Get independent volume for one sound type. */
  public getSoundVolume(sound: SoundType): number {
    return this.soundVolumes[sound];
  }

  /**
   * Dry/wet reverb mix, 0..1.
   * 0 = dry only, 1 = convolver wet only, default ~0.28.
   * Dry remains parallel/direct; wet is convolved concrete-room reverb.
   */
  public setReverbMix(mix: number): void {
    this.reverbMix = clamp01(mix);
    this.applyReverbMix();
  }

  /** Current dry/wet reverb mix. */
  public getReverbMix(): number {
    return this.reverbMix;
  }

  // ---------------------------------------------------------------------------
  // Internal synthesis / routing
  // ---------------------------------------------------------------------------

  private getSoundGain(sound: SoundType): GainNode | null {
    return this.soundGains.get(sound) ?? null;
  }

  private applyMasterVolume(): void {
    if (this.masterGain) {
      this.masterGain.gain.value = this.masterVolume;
    }
  }

  private applyReverbMix(): void {
    if (this.dryGain) this.dryGain.gain.value = 1 - this.reverbMix;
    if (this.wetGain) this.wetGain.gain.value = this.reverbMix;
  }

  private emitNoiseBurst(sound: SoundType, options: NoiseBurstOptions): void {
    const ctx = this.context;
    const output = this.getSoundGain(sound);
    if (!ctx || !output || !this.noiseBuffer) return;

    const duration = clampRange(options.duration ?? 0.03, 0.005, 2);
    const delay = Math.max(0, Number.isFinite(options.delay ?? 0) ? (options.delay ?? 0) : 0);
    const start = ctx.currentTime + delay;
    const peak = clampRange(options.peak ?? 0.6, 0.0001, 1);
    const attack = clampRange(options.attack ?? 0.001, 0.0001, duration * 0.5);

    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = false;

    const filter = ctx.createBiquadFilter();
    filter.type = options.filterType ?? 'highpass';
    filter.frequency.value = options.filterFrequency ?? 1200;
    filter.Q.value = options.filterQ ?? 1;

    const env = ctx.createGain();
    env.gain.value = 0;

    source.connect(filter);
    filter.connect(env);
    env.connect(output);

    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    this.registerOneShot(sound, source);
    source.start(start);
    source.stop(start + duration + 0.02);

    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      env.disconnect();
      this.removeOneShot(sound, source);
    };
  }

  private registerOneShot(sound: SoundType, source: AudioBufferSourceNode): void {
    let sources = this.oneShotSources.get(sound);
    if (!sources) {
      sources = new Set<AudioBufferSourceNode>();
      this.oneShotSources.set(sound, sources);
    }
    sources.add(source);
  }

  private removeOneShot(sound: SoundType, source: AudioBufferSourceNode): void {
    this.oneShotSources.get(sound)?.delete(source);
  }

  private stopOneShots(sound: SoundType): void {
    const sources = this.oneShotSources.get(sound);
    if (!sources) return;

    for (const source of [...sources]) {
      safeStop(source);
      source.disconnect();
      sources.delete(source);
    }
  }

  // ---------------------------------------------------------------------------
  // Geiger scheduling
  // ---------------------------------------------------------------------------

  private restartGeigerScheduling(): void {
    this.clearGeigerTimer();
    this.scheduleNextGeigerTick();
  }

  private clearGeigerTimer(): void {
    if (this.geigerTimer !== null) {
      clearTimeout(this.geigerTimer);
      this.geigerTimer = null;
    }
  }

  private scheduleNextGeigerTick(): void {
    if (!this.geigerActive || !this.context) return;
    if (this.geigerCps <= this.geigerThreshold || this.geigerCps <= 0) return;

    const delayMs = Math.max(1, this.geigerDelaySeconds(this.geigerCps) * 1000);
    this.geigerTimer = setTimeout(() => {
      this.geigerTimer = null;
      if (!this.geigerActive || !this.context) return;
      if (this.geigerCps <= this.geigerThreshold || this.geigerCps <= 0) return;

      this.emitGeigerTick();
      this.scheduleNextGeigerTick();
    }, delayMs);
  }

  /** Exponential inter-arrival time for Poisson ticks, seconds. */
  private geigerDelaySeconds(cps: number): number {
    const rate = clampRange(cps, 0.000001, Number.MAX_SAFE_INTEGER);
    const exponential = -Math.log(1 - Math.random() + Number.MIN_VALUE) / rate;
    return Math.max(0.001, exponential);
  }

  private emitGeigerTick(): void {
    this.emitNoiseBurst('geiger', {
      duration: GEIGER_TICK_DURATION_SECONDS,
      filterType: 'highpass',
      filterFrequency: GEIGER_FILTER_FREQUENCY_HZ,
      filterQ: 1,
      peak: GEIGER_PEAK,
      attack: 0.0005,
    });
  }

  // ---------------------------------------------------------------------------
  // Buffer generation
  // ---------------------------------------------------------------------------

  private createNoiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const length = Math.max(1, Math.floor(seconds * ctx.sampleRate));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    return buffer;
  }

  /**
   * Generate ~1.1s stereo concrete-room impulse response:
   * white noise * exponential decay, then one-pole low-pass filtering.
   */
  private createConcreteRoomImpulseResponse(ctx: BaseAudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(REVERB_DURATION_SECONDS * sampleRate));
    const buffer = ctx.createBuffer(2, length, sampleRate);
    const decaySamples = Math.max(1, REVERB_DECAY_SECONDS * sampleRate);
    const alpha = 1 - Math.exp((-2 * Math.PI * REVERB_LOWPASS_CUTOFF_HZ) / sampleRate);

    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let lowpassed = 0;
      let peak = 0;

      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        const exponential = Math.exp(-i / decaySamples);
        lowpassed += alpha * (white * exponential - lowpassed);
        data[i] = lowpassed;
        peak = Math.max(peak, Math.abs(lowpassed));
      }

      if (peak > 0) {
        for (let i = 0; i < length; i += 1) {
          data[i] = (data[i] / peak) * 0.85;
        }
      }
    }

    return buffer;
  }
}

/** Singleton procedural sound engine. */
export const soundEngine = new SoundEngine();

export default soundEngine;
