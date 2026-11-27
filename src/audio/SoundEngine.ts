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
  | 'hvac'
  | 'turbine'
  | 'click'
  | 'relay'
  | 'servo'
  | 'geiger'
  | 'klaxon'
  | 'breakerSwitch'
  | 'motorizedValve'
  | 'rodDrive'
  | 'scram'
  | 'sliderDetent'
  | 'alarmChime'
  | 'ackSilence';

export const SOUND_TYPES: readonly SoundType[] = [
  'hum',
  'hvac',
  'turbine',
  'click',
  'relay',
  'servo',
  'geiger',
  'klaxon',
  'breakerSwitch',
  'motorizedValve',
  'rodDrive',
  'scram',
  'sliderDetent',
  'alarmChime',
  'ackSilence',
];

export const DEFAULT_SOUND_VOLUMES: Readonly<Record<SoundType, number>> = {
  hum: 0.15,
  hvac: 0.08,
  turbine: 0.22,
  click: 0.5,
  relay: 0.55,
  servo: 0.35,
  geiger: 0.6,
  klaxon: 0.45,
  breakerSwitch: 0.7,
  motorizedValve: 0.5,
  rodDrive: 0.4,
  scram: 0.8,
  sliderDetent: 0.25,
  alarmChime: 0.6,
  ackSilence: 0.3,
};

// 50 Hz mains/electrical hum.
const HUM_FREQUENCY_HZ = 50;

// HVAC rumble: very low frequency filtered noise.
const HVAC_BASE_FREQUENCY_HZ = 28;
const HVAC_FILTER_Q = 2;

// RPM-scaled turbine drone. Frequency = base + RPM * per-RPM scale.
const TURBINE_BASE_FREQUENCY_HZ = 24;
const TURBINE_FREQUENCY_PER_RPM = 0.045;
const TURBINE_MIN_RPM = 0;
const TURBINE_MAX_RPM = 3000;
const TURBINE_BANDPASS_Q = 6;

// Coolant flow roar (MCP pump): bandpass noise around 180-300 Hz.
const COOLANT_FLOW_MIN_FREQ_HZ = 160;
const COOLANT_FLOW_MAX_FREQ_HZ = 320;
const COOLANT_FLOW_FILTER_Q = 3;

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

// Alarm chime constants.
const ALARM_CRITICAL_HIGH_FREQUENCY_HZ = 880;
const ALARM_CRITICAL_LOW_FREQUENCY_HZ = 440;
const ALARM_CRITICAL_HALF_PERIOD_SECONDS = 0.15; // Faster alternation for urgency
const ALARM_CRITICAL_DURATION_SECONDS = 1.5; // Longer for critical
const ALARM_CRITICAL_PEAK = 0.9;

const ALARM_CAUTION_FREQUENCY_HZ = 440;
const ALARM_CAUTION_DURATION_SECONDS = 0.35; // Shorter for caution
const ALARM_CAUTION_PEAK = 0.4; // Quieter/muted

// Acknowledgment silence click.
const ACK_SILENCE_FREQUENCY_HZ = 800;
const ACK_SILENCE_DURATION_SECONDS = 0.06;
const ACK_SILENCE_PEAK = 0.25; // Soft, low volume

// Heavy breaker/pump switch: dual transient + contactor clunk + motor spin-up.
const BREAKER_SNAP_DURATION = 0.012;
const BREAKER_SNAP_FREQUENCY_HZ = 2200;
const BREAKER_SNAP_Q = 2;
const BREAKER_CLUNK_FREQUENCY_HZ = 110;
const BREAKER_CLUNK_DURATION = 0.08;
const BREAKER_CLUNK_Q = 3;
const BREAKER_MOTOR_SPINUP_DURATION = 0.35;
const BREAKER_MOTOR_START_FREQ = 60;
const BREAKER_MOTOR_END_FREQ = 420;
const BREAKER_MOTOR_Q = 4;

// Motorized valve: stepper whirr + metallic seat thunk.
const VALVE_STEPPER_DURATION = 0.55;
const VALVE_STEPPER_START_FREQ = 180;
const VALVE_STEPPER_END_FREQ = 1600;
const VALVE_STEPPER_Q = 3;
const VALVE_THUNK_FREQUENCY_HZ = 140;
const VALVE_THUNK_DURATION = 0.06;
const VALVE_THUNK_Q = 4;

// Control rod drive: rhythmic magnetic-jack ratchet pulses.
const ROD_RATCHET_INTERVAL_BASE = 0.085; // seconds between pulses at 1x speed
const ROD_RATCHET_DURATION = 0.018;
const ROD_RATCHET_FREQUENCY_HZ = 950;
const ROD_RATCHET_Q = 2.5;
const ROD_RATCHET_PEAK = 0.6;

// AZ-5 SCRAM sequence.
const SCRAM_COVER_FLIP_DURATION = 0.12;
const SCRAM_COVER_FLIP_FREQ = 650;
const SCRAM_BUTTON_SLAM_FREQ = 85;
const SCRAM_BUTTON_SLAM_DURATION = 0.15;
const SCRAM_RELAY_CASCADE_COUNT = 6;
const SCRAM_RELAY_GAP = 0.045;

// Slider detent micro-ticks.
const SLIDER_DETENT_DURATION = 0.006;
const SLIDER_DETENT_FREQUENCY_HZ = 3200;
const SLIDER_DETENT_Q = 3;
const SLIDER_DETENT_PEAK = 0.35;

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
  private hvacSource: AudioBufferSourceNode | null = null;
  private hvacFilter: BiquadFilterNode | null = null;
  private hvacGain: GainNode | null = null;
  private turbineOscillator: OscillatorNode | null = null;
  private turbineFilter: BiquadFilterNode | null = null;
  private coolantFlowSource: AudioBufferSourceNode | null = null;
  private coolantFlowFilter: BiquadFilterNode | null = null;
  private coolantFlowGain: GainNode | null = null;
  private klaxonOscillator: OscillatorNode | null = null;
  private klaxonTimer: ReturnType<typeof setInterval> | null = null;
  private klaxonPhase = 0;

  // Rod drive scheduling.
  private rodDriveTimer: ReturnType<typeof setTimeout> | null = null;
  private rodDriveActive = false;
  private rodDriveInterval = ROD_RATCHET_INTERVAL_BASE;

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

    // Start the background bed automatically (hum + HVAC rumble)
    this.playHum();
    this.playHvac();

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
  // Background Bed: Hum + HVAC
  // ---------------------------------------------------------------------------

  /** Start sustained 50 Hz electrical hum + 100 Hz harmonic. No-op if already running. */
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

    this.updateHumGain();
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

  /** Set hum intensity (0..1). Scales electrical hum and coolant flow roar. */
  public setHumIntensity(intensity: number): void {
    this.humIntensity = clamp01(intensity);
    this.updateHumGain();
    this.updateCoolantFlowGain();
  }

  private updateHumGain(): void {
    const gain = this.getSoundGain('hum');
    if (!gain) return;
    // Base hum level scaled by intensity (0.05 to 0.25 range)
    const baseLevel = 0.05 + this.humIntensity * 0.2;
    gain.gain.value = baseLevel * this.soundVolumes.hum;
  }

  /** Start continuous HVAC/air rumble (low-passed filtered noise). */
  public playHvac(): void {
    const ctx = this.context;
    const output = this.getSoundGain('hvac');
    if (!ctx || !output || this.hvacSource || !this.noiseBuffer) return;

    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = HVAC_BASE_FREQUENCY_HZ;
    filter.Q.value = HVAC_FILTER_Q;

    const env = ctx.createGain();
    env.gain.value = 0;

    source.connect(filter);
    filter.connect(env);
    env.connect(output);

    const now = ctx.currentTime;
    // Gentle fade-in over 2 seconds
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(1, now + 2);

    source.start(now);

    this.hvacSource = source;
    this.hvacFilter = filter;
    this.hvacGain = env;
  }

  /** Stop HVAC rumble. */
  public stopHvac(): void {
    if (this.hvacSource) {
      safeStop(this.hvacSource);
      this.hvacSource.disconnect();
      this.hvacSource = null;
    }
    if (this.hvacFilter) {
      this.hvacFilter.disconnect();
      this.hvacFilter = null;
    }
    if (this.hvacGain) {
      this.hvacGain.disconnect();
      this.hvacGain = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Dynamic Layering: Turbine + Coolant Flow
  // ---------------------------------------------------------------------------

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

  /** Start or update coolant flow roar (MCP pump). Intensity scales with humIntensity. */
  public playCoolantFlow(intensity: number): void {
    const ctx = this.context;
    const output = this.getSoundGain('hum'); // Shares hum bus for cohesive mixing
    if (!ctx || !output || !this.noiseBuffer) return;

    const clampedIntensity = clamp01(intensity);
    const now = ctx.currentTime;

    if (!this.coolantFlowSource || !this.coolantFlowFilter || !this.coolantFlowGain) {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = COOLANT_FLOW_MIN_FREQ_HZ;
      filter.Q.value = COOLANT_FLOW_FILTER_Q;

      const env = ctx.createGain();
      env.gain.value = 0;

      source.connect(filter);
      filter.connect(env);
      env.connect(output);

      source.start(now);

      this.coolantFlowSource = source;
      this.coolantFlowFilter = filter;
      this.coolantFlowGain = env;
    }

    // Modulate filter frequency and gain based on intensity
    const targetFreq = COOLANT_FLOW_MIN_FREQ_HZ + clampedIntensity * (COOLANT_FLOW_MAX_FREQ_HZ - COOLANT_FLOW_MIN_FREQ_HZ);
    const targetGain = clampedIntensity * 0.6 * this.soundVolumes.hum;

    this.coolantFlowFilter.frequency.setTargetAtTime(targetFreq, now, 0.15);
    this.coolantFlowGain.gain.setTargetAtTime(targetGain, now, 0.15);
  }

  /** Stop coolant flow roar. */
  public stopCoolantFlow(): void {
    if (this.coolantFlowSource) {
      safeStop(this.coolantFlowSource);
      this.coolantFlowSource.disconnect();
      this.coolantFlowSource = null;
    }
    if (this.coolantFlowFilter) {
      this.coolantFlowFilter.disconnect();
      this.coolantFlowFilter = null;
    }
    if (this.coolantFlowGain) {
      this.coolantFlowGain.disconnect();
      this.coolantFlowGain = null;
    }
  }

  private updateCoolantFlowGain(): void {
    // Coolant flow is driven by humIntensity when MCP pumps are active
    // The App should call playCoolantFlow() directly with pump flow rate
    // This method ensures gain structure stays consistent if intensity changes
    if (this.coolantFlowGain && this.coolantFlowFilter) {
      const now = this.context?.currentTime ?? 0;
      const targetGain = this.humIntensity * 0.6 * this.soundVolumes.hum;
      this.coolantFlowGain.gain.setTargetAtTime(targetGain, now, 0.15);
    }
  }

  // ---------------------------------------------------------------------------
  // Mechanical Foley: Heavy Breaker/Pump Switch
  // ---------------------------------------------------------------------------

  /**
   * Play heavy breaker/pump switch (MCP, FW, Grid Breakers).
   * Crisp dual-transient mechanical toggle snap + heavy electromagnetic contactor clunk
   * (110 Hz low-end thud + filtered noise burst) + audible motor spin-up pitch sweep while transitioning.
   */
  public playBreakerSwitch(isClosing: boolean = true): void {
    const ctx = this.context;
    const output = this.getSoundGain('breakerSwitch');
    if (!ctx || !output || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Dual-transient mechanical toggle snap (two very short high-frequency clicks)
    this.emitNoiseBurst('breakerSwitch', {
      duration: BREAKER_SNAP_DURATION,
      filterType: 'highpass',
      filterFrequency: BREAKER_SNAP_FREQUENCY_HZ,
      filterQ: BREAKER_SNAP_Q,
      peak: 0.9,
      attack: 0.0005,
    });

    this.emitNoiseBurst('breakerSwitch', {
      duration: BREAKER_SNAP_DURATION,
      delay: 0.008,
      filterType: 'highpass',
      filterFrequency: BREAKER_SNAP_FREQUENCY_HZ * 1.3,
      filterQ: BREAKER_SNAP_Q,
      peak: 0.75,
      attack: 0.0005,
    });

    // 2. Heavy electromagnetic contactor clunk (110 Hz low-end thud + filtered noise burst)
    const clunkOsc = ctx.createOscillator();
    clunkOsc.type = 'sine';
    clunkOsc.frequency.value = BREAKER_CLUNK_FREQUENCY_HZ;

    const clunkFilter = ctx.createBiquadFilter();
    clunkFilter.type = 'lowpass';
    clunkFilter.frequency.value = BREAKER_CLUNK_FREQUENCY_HZ * 2.5;
    clunkFilter.Q.value = BREAKER_CLUNK_Q;

    const clunkEnv = ctx.createGain();
    clunkEnv.gain.value = 0;

    clunkOsc.connect(clunkFilter);
    clunkFilter.connect(clunkEnv);
    clunkEnv.connect(output);

    clunkOsc.start(now);
    clunkEnv.gain.setValueAtTime(0, now);
    clunkEnv.gain.linearRampToValueAtTime(0.8, now + 0.003);
    clunkEnv.gain.exponentialRampToValueAtTime(0.0001, now + BREAKER_CLUNK_DURATION);
    clunkOsc.stop(now + BREAKER_CLUNK_DURATION + 0.01);

    // Add noise burst to clunk for electromagnetic "snap"
    this.emitNoiseBurst('breakerSwitch', {
      duration: BREAKER_CLUNK_DURATION * 0.6,
      delay: 0.002,
      filterType: 'bandpass',
      filterFrequency: 180,
      filterQ: 2,
      peak: 0.5,
      attack: 0.001,
    });

    // 3. Motor spin-up pitch sweep while transitioning (direction depends on isClosing)
    const motorSource = ctx.createBufferSource();
    motorSource.buffer = this.noiseBuffer;
    motorSource.loop = false;

    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'bandpass';
    motorFilter.Q.value = BREAKER_MOTOR_Q;

    const motorEnv = ctx.createGain();
    motorEnv.gain.value = 0;

    motorSource.connect(motorFilter);
    motorFilter.connect(motorEnv);
    motorEnv.connect(output);

    const startFreq = isClosing ? BREAKER_MOTOR_START_FREQ : BREAKER_MOTOR_END_FREQ;
    const endFreq = isClosing ? BREAKER_MOTOR_END_FREQ : BREAKER_MOTOR_START_FREQ;

    const motorStart = now + 0.02; // Slight delay after clunk
    motorFilter.frequency.setValueAtTime(startFreq, motorStart);
    motorFilter.frequency.exponentialRampToValueAtTime(endFreq, motorStart + BREAKER_MOTOR_SPINUP_DURATION);

    motorEnv.gain.setValueAtTime(0, motorStart);
    motorEnv.gain.linearRampToValueAtTime(0.45, motorStart + 0.02);
    motorEnv.gain.linearRampToValueAtTime(0.35, motorStart + BREAKER_MOTOR_SPINUP_DURATION * 0.7);
    motorEnv.gain.exponentialRampToValueAtTime(0.0001, motorStart + BREAKER_MOTOR_SPINUP_DURATION);

    motorSource.start(motorStart);
    motorSource.stop(motorStart + BREAKER_MOTOR_SPINUP_DURATION + 0.02);

    motorSource.onended = () => {
      motorSource.disconnect();
      motorFilter.disconnect();
      motorEnv.disconnect();
    };

    clunkOsc.onended = () => {
      clunkOsc.disconnect();
      clunkFilter.disconnect();
      clunkEnv.disconnect();
    };
  }

  // ---------------------------------------------------------------------------
  // Mechanical Foley: Motorized Valves (TSV, GVP, BRU-K)
  // ---------------------------------------------------------------------------

  /**
   * Play motorized valve sound (TSV, GVP, BRU-K).
   * Stepper-actuator servo whirr during travel + solid metallic seat thunk when reaching limit.
   * @param isOpening - true for opening, false for closing
   * @param travelDuration - duration of valve travel in seconds (default ~0.55s)
   */
  public playMotorizedValve(isOpening: boolean = true, travelDuration: number = VALVE_STEPPER_DURATION): void {
    const ctx = this.context;
    const output = this.getSoundGain('motorizedValve');
    if (!ctx || !output || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const duration = clampRange(travelDuration, 0.15, 3);

    // Stepper-actuator servo whirr during travel
    const stepperSource = ctx.createBufferSource();
    stepperSource.buffer = this.noiseBuffer;
    stepperSource.loop = false;

    const stepperFilter = ctx.createBiquadFilter();
    stepperFilter.type = 'bandpass';
    stepperFilter.Q.value = VALVE_STEPPER_Q;

    const stepperEnv = ctx.createGain();
    stepperEnv.gain.value = 0;

    stepperSource.connect(stepperFilter);
    stepperFilter.connect(stepperEnv);
    stepperEnv.connect(output);

    const startFreq = isOpening ? VALVE_STEPPER_START_FREQ : VALVE_STEPPER_END_FREQ;
    const endFreq = isOpening ? VALVE_STEPPER_END_FREQ : VALVE_STEPPER_START_FREQ;

    stepperFilter.frequency.setValueAtTime(startFreq, now);
    stepperFilter.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

    stepperEnv.gain.setValueAtTime(0, now);
    stepperEnv.gain.linearRampToValueAtTime(0.5, now + Math.min(0.05, duration * 0.15));
    stepperEnv.gain.linearRampToValueAtTime(0.4, now + duration * 0.7);
    stepperEnv.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    stepperSource.start(now);
    stepperSource.stop(now + duration + 0.02);

    stepperSource.onended = () => {
      stepperSource.disconnect();
      stepperFilter.disconnect();
      stepperEnv.disconnect();
    };

    // Solid metallic seat thunk when reaching open/closed limit
    const thunkDelay = duration;
    const thunkOsc = ctx.createOscillator();
    thunkOsc.type = 'sine';
    thunkOsc.frequency.value = VALVE_THUNK_FREQUENCY_HZ;

    const thunkFilter = ctx.createBiquadFilter();
    thunkFilter.type = 'lowpass';
    thunkFilter.frequency.value = VALVE_THUNK_FREQUENCY_HZ * 3;
    thunkFilter.Q.value = VALVE_THUNK_Q;

    const thunkEnv = ctx.createGain();
    thunkEnv.gain.value = 0;

    thunkOsc.connect(thunkFilter);
    thunkFilter.connect(thunkEnv);
    thunkEnv.connect(output);

    const thunkStart = now + thunkDelay;
    thunkOsc.start(thunkStart);
    thunkEnv.gain.setValueAtTime(0, thunkStart);
    thunkEnv.gain.linearRampToValueAtTime(0.7, thunkStart + 0.002);
    thunkEnv.gain.exponentialRampToValueAtTime(0.0001, thunkStart + VALVE_THUNK_DURATION);
    thunkOsc.stop(thunkStart + VALVE_THUNK_DURATION + 0.01);

    // Add a little noise "ring" to the thunk
    this.emitNoiseBurst('motorizedValve', {
      duration: VALVE_THUNK_DURATION * 0.8,
      delay: thunkDelay + 0.001,
      filterType: 'bandpass',
      filterFrequency: VALVE_THUNK_FREQUENCY_HZ * 4,
      filterQ: 2,
      peak: 0.3,
      attack: 0.001,
    });

    thunkOsc.onended = () => {
      thunkOsc.disconnect();
      thunkFilter.disconnect();
      thunkEnv.disconnect();
    };
  }

  // ---------------------------------------------------------------------------
  // Mechanical Foley: Control Rod Drives (RR, AR, USP)
  // ---------------------------------------------------------------------------

  /**
   * Start or stop control rod drive rhythmic ratchet/click pulses.
   * Distinct rhythmic magnetic-jack ratchet/click pulses while rods are moving.
   * @param isMoving - whether rods are currently moving
   * @param stepsPerSecond - speed of rod movement in steps/second (default ~11.7 Hz)
   */
  public playRodDrive(isMoving: boolean, stepsPerSecond: number = 1 / ROD_RATCHET_INTERVAL_BASE): void {
    if (isMoving) {
      this.startRodDrive(stepsPerSecond);
    } else {
      this.stopRodDrive();
    }
  }

  private startRodDrive(stepsPerSecond: number): void {
    if (this.rodDriveActive) {
      // Update interval if speed changed
      this.rodDriveInterval = clampRange(1 / stepsPerSecond, 0.025, 0.5);
      return;
    }

    this.rodDriveActive = true;
    this.rodDriveInterval = clampRange(1 / stepsPerSecond, 0.025, 0.5);
    this.scheduleNextRodRatchet();
  }

  private stopRodDrive(): void {
    this.rodDriveActive = false;
    if (this.rodDriveTimer !== null) {
      clearTimeout(this.rodDriveTimer);
      this.rodDriveTimer = null;
    }
  }

  private scheduleNextRodRatchet(): void {
    if (!this.rodDriveActive || !this.context) return;

    const delayMs = Math.max(1, this.rodDriveInterval * 1000);
    this.rodDriveTimer = setTimeout(() => {
      this.rodDriveTimer = null;
      if (!this.rodDriveActive || !this.context) return;
      this.emitRodRatchet();
      this.scheduleNextRodRatchet();
    }, delayMs);
  }

  private emitRodRatchet(): void {
    const ctx = this.context;
    const output = this.getSoundGain('rodDrive');
    if (!ctx || !output) return;

    const now = ctx.currentTime;

    // Magnetic-jack ratchet: sharp metallic click with harmonic resonance
    const ratchetOsc = ctx.createOscillator();
    ratchetOsc.type = 'square';
    ratchetOsc.frequency.value = ROD_RATCHET_FREQUENCY_HZ;

    const ratchetFilter = ctx.createBiquadFilter();
    ratchetFilter.type = 'bandpass';
    ratchetFilter.frequency.value = ROD_RATCHET_FREQUENCY_HZ;
    ratchetFilter.Q.value = ROD_RATCHET_Q;

    const ratchetEnv = ctx.createGain();
    ratchetEnv.gain.value = 0;

    ratchetOsc.connect(ratchetFilter);
    ratchetFilter.connect(ratchetEnv);
    ratchetEnv.connect(output);

    ratchetOsc.start(now);
    ratchetEnv.gain.setValueAtTime(0, now);
    ratchetEnv.gain.linearRampToValueAtTime(ROD_RATCHET_PEAK, now + 0.001);
    ratchetEnv.gain.exponentialRampToValueAtTime(0.0001, now + ROD_RATCHET_DURATION);
    ratchetOsc.stop(now + ROD_RATCHET_DURATION + 0.005);

    // Add a subtle noise component for mechanical texture
    this.emitNoiseBurst('rodDrive', {
      duration: ROD_RATCHET_DURATION * 0.7,
      filterType: 'highpass',
      filterFrequency: ROD_RATCHET_FREQUENCY_HZ * 0.8,
      filterQ: 1.5,
      peak: ROD_RATCHET_PEAK * 0.4,
      attack: 0.0005,
    });

    ratchetOsc.onended = () => {
      ratchetOsc.disconnect();
      ratchetFilter.disconnect();
      ratchetEnv.disconnect();
    };
  }

  // ---------------------------------------------------------------------------
  // Mechanical Foley: AZ-5 SCRAM
  // ---------------------------------------------------------------------------

  /**
   * Play full AZ-5 SCRAM sequence:
   * - Heavy hinged safety-cover flip clack
   * - Deep mechanical mushroom-button slam
   * - Cascading relay drop-out
   * - Soviet two-tone klaxon (starts automatically)
   */
  public playScram(): void {
    const ctx = this.context;
    const output = this.getSoundGain('scram');
    if (!ctx || !output || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Heavy hinged safety-cover flip clack
    const coverFlipOsc = ctx.createOscillator();
    coverFlipOsc.type = 'triangle';
    coverFlipOsc.frequency.value = SCRAM_COVER_FLIP_FREQ;

    const coverFlipFilter = ctx.createBiquadFilter();
    coverFlipFilter.type = 'bandpass';
    coverFlipFilter.frequency.value = SCRAM_COVER_FLIP_FREQ;
    coverFlipFilter.Q.value = 3;

    const coverFlipEnv = ctx.createGain();
    coverFlipEnv.gain.value = 0;

    coverFlipOsc.connect(coverFlipFilter);
    coverFlipFilter.connect(coverFlipEnv);
    coverFlipEnv.connect(output);

    coverFlipOsc.start(now);
    coverFlipEnv.gain.setValueAtTime(0, now);
    coverFlipEnv.gain.linearRampToValueAtTime(0.6, now + 0.005);
    coverFlipEnv.gain.exponentialRampToValueAtTime(0.0001, now + SCRAM_COVER_FLIP_DURATION);
    coverFlipOsc.stop(now + SCRAM_COVER_FLIP_DURATION + 0.01);

    // Add mechanical "clack" noise
    this.emitNoiseBurst('scram', {
      duration: SCRAM_COVER_FLIP_DURATION * 0.8,
      filterType: 'bandpass',
      filterFrequency: 450,
      filterQ: 2,
      peak: 0.5,
      attack: 0.001,
    });

    coverFlipOsc.onended = () => {
      coverFlipOsc.disconnect();
      coverFlipFilter.disconnect();
      coverFlipEnv.disconnect();
    };

    // 2. Deep mechanical mushroom-button slam (delayed slightly after cover flip)
    const buttonDelay = SCRAM_COVER_FLIP_DURATION * 0.6;
    const buttonOsc = ctx.createOscillator();
    buttonOsc.type = 'sine';
    buttonOsc.frequency.value = SCRAM_BUTTON_SLAM_FREQ;

    const buttonFilter = ctx.createBiquadFilter();
    buttonFilter.type = 'lowpass';
    buttonFilter.frequency.value = SCRAM_BUTTON_SLAM_FREQ * 4;
    buttonFilter.Q.value = 5;

    const buttonEnv = ctx.createGain();
    buttonEnv.gain.value = 0;

    buttonOsc.connect(buttonFilter);
    buttonFilter.connect(buttonEnv);
    buttonEnv.connect(output);

    const buttonStart = now + buttonDelay;
    buttonOsc.start(buttonStart);
    buttonEnv.gain.setValueAtTime(0, buttonStart);
    buttonEnv.gain.linearRampToValueAtTime(0.9, buttonStart + 0.002);
    buttonEnv.gain.exponentialRampToValueAtTime(0.0001, buttonStart + SCRAM_BUTTON_SLAM_DURATION);
    buttonOsc.stop(buttonStart + SCRAM_BUTTON_SLAM_DURATION + 0.02);

    // Heavy impact noise burst
    this.emitNoiseBurst('scram', {
      duration: SCRAM_BUTTON_SLAM_DURATION * 0.7,
      delay: buttonDelay + 0.001,
      filterType: 'lowpass',
      filterFrequency: 120,
      filterQ: 3,
      peak: 0.7,
      attack: 0.0005,
    });

    buttonOsc.onended = () => {
      buttonOsc.disconnect();
      buttonFilter.disconnect();
      buttonEnv.disconnect();
    };

    // 3. Cascading relay drop-out (starts after button slam)
    const cascadeStart = buttonStart + SCRAM_BUTTON_SLAM_DURATION * 0.4;
    for (let i = 0; i < SCRAM_RELAY_CASCADE_COUNT; i++) {
      const relayTime = cascadeStart + i * SCRAM_RELAY_GAP;
      const gainScale = 1 - i * 0.12; // Each relay slightly quieter

      this.emitNoiseBurst('scram', {
        duration: RELAY_BURST_DURATION_SECONDS * 1.5,
        delay: relayTime - now,
        filterType: 'bandpass',
        filterFrequency: RELAY_FILTER_FREQUENCY_HZ * (1 - i * 0.05),
        filterQ: 0.8,
        peak: RELAY_PEAK * gainScale,
        attack: 0.001,
      });

      // Second burst for each relay (double-clack)
      this.emitNoiseBurst('scram', {
        duration: RELAY_BURST_DURATION_SECONDS * 1.2,
        delay: relayTime - now + RELAY_GAP_SECONDS * 0.8,
        filterType: 'bandpass',
        filterFrequency: RELAY_FILTER_FREQUENCY_HZ * (1 - i * 0.05),
        filterQ: 0.8,
        peak: RELAY_PEAK * gainScale * 0.85,
        attack: 0.001,
      });
    }

    // 4. Start Soviet two-tone klaxon (continues until stopKlaxon called)
    this.playKlaxon();
  }

  // ---------------------------------------------------------------------------
  // Mechanical Foley: Slider Detent Micro-ticks
  // ---------------------------------------------------------------------------

  /**
   * Play subtle tactile detent micro-tick as slider values step.
   */
  public playSliderDetent(): void {
    this.emitNoiseBurst('sliderDetent', {
      duration: SLIDER_DETENT_DURATION,
      filterType: 'bandpass',
      filterFrequency: SLIDER_DETENT_FREQUENCY_HZ,
      filterQ: SLIDER_DETENT_Q,
      peak: SLIDER_DETENT_PEAK,
      attack: 0.0003,
    });
  }

  // ---------------------------------------------------------------------------
  // Existing Sounds (Click, Relay, Servo, Geiger, Klaxon)
  // ---------------------------------------------------------------------------

  /** Metallic switch click: short noise burst with envelope + second higher-frequency burst for metallic texture. */
  public playClick(): void {
    // Primary click - metallic high-frequency burst
    this.emitNoiseBurst('click', {
      duration: CLICK_DURATION_SECONDS,
      filterType: 'highpass',
      filterFrequency: CLICK_FILTER_FREQUENCY_HZ,
      filterQ: 1,
      peak: CLICK_PEAK,
      attack: 0.001,
    });

    // Secondary higher-frequency burst for richer metallic texture
    this.emitNoiseBurst('click', {
      duration: CLICK_DURATION_SECONDS * 0.6,
      delay: 0.002,
      filterType: 'highpass',
      filterFrequency: CLICK_FILTER_FREQUENCY_HZ * 2.2,
      filterQ: 1.5,
      peak: CLICK_PEAK * 0.45,
      attack: 0.0005,
    });
  }

  /** Stop any currently sounding switch clicks. */
  public stopClick(): void {
    this.stopOneShots('click');
  }

  /** Relay clack: two distinct short noise bursts with different tonal character. */
  public playRelay(): void {
    // First burst - lower, heavier "clack"
    this.emitNoiseBurst('relay', {
      duration: RELAY_BURST_DURATION_SECONDS,
      filterType: 'bandpass',
      filterFrequency: RELAY_FILTER_FREQUENCY_HZ,
      filterQ: 0.8,
      peak: RELAY_PEAK,
      attack: 0.001,
    });

    // Second burst - higher, sharper "click" for distinct double-clack character
    this.emitNoiseBurst('relay', {
      duration: RELAY_BURST_DURATION_SECONDS * 0.85,
      delay: RELAY_GAP_SECONDS,
      filterType: 'bandpass',
      filterFrequency: RELAY_FILTER_FREQUENCY_HZ * 1.6,
      filterQ: 1.2,
      peak: RELAY_PEAK * 0.8,
      attack: 0.0008,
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

  // ---------------------------------------------------------------------------
  // Alarm Chime & Acknowledgment
  // ---------------------------------------------------------------------------

  /**
   * Play audible alarm chime on new annunciator activation.
   * @param isCritical - true for CRITICAL (Red): two-tone Soviet warning klaxon pattern (440Hz/880Hz alternating square wave), louder, longer
   *                     false for CAUTION (Amber): single muted chime (440Hz sine burst), shorter, quieter
   */
  public playAlarmChime(isCritical: boolean): void {
    const ctx = this.context;
    const output = this.getSoundGain('alarmChime');
    if (!ctx || !output) return;

    const now = ctx.currentTime;

    if (isCritical) {
      // CRITICAL (Red): Two-tone Soviet warning klaxon pattern
      // Alternating 440Hz/880Hz square wave, louder, longer
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = ALARM_CRITICAL_LOW_FREQUENCY_HZ;
      osc.connect(output);

      let phase = 0;
      const timer = setInterval(() => {
        const activeCtx = this.context;
        const activeOsc = osc;
        if (!activeCtx || !activeOsc) return;

        phase = 1 - phase;
        const frequency =
          phase === 0 ? ALARM_CRITICAL_LOW_FREQUENCY_HZ : ALARM_CRITICAL_HIGH_FREQUENCY_HZ;
        activeOsc.frequency.setValueAtTime(frequency, activeCtx.currentTime);
      }, ALARM_CRITICAL_HALF_PERIOD_SECONDS * 1000);

      osc.start(now);

      // Envelope: fade in quickly, sustain, then fade out
      const env = ctx.createGain();
      env.gain.value = 0;
      osc.disconnect();
      osc.connect(env);
      env.connect(output);

      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(ALARM_CRITICAL_PEAK, now + 0.02);
      env.gain.setValueAtTime(ALARM_CRITICAL_PEAK, now + ALARM_CRITICAL_DURATION_SECONDS - 0.15);
      env.gain.exponentialRampToValueAtTime(0.0001, now + ALARM_CRITICAL_DURATION_SECONDS);

      osc.stop(now + ALARM_CRITICAL_DURATION_SECONDS + 0.02);

      // Clean up timer after duration
      setTimeout(() => {
        clearInterval(timer);
        osc.disconnect();
        env.disconnect();
      }, (ALARM_CRITICAL_DURATION_SECONDS + 0.05) * 1000);

      // Add a subtle noise burst at onset for impact
      this.emitNoiseBurst('alarmChime', {
        duration: 0.08,
        filterType: 'bandpass',
        filterFrequency: 600,
        filterQ: 2,
        peak: ALARM_CRITICAL_PEAK * 0.3,
        attack: 0.001,
      });
    } else {
      // CAUTION (Amber): Single muted chime (440Hz sine burst), shorter, quieter
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = ALARM_CAUTION_FREQUENCY_HZ;

      const env = ctx.createGain();
      env.gain.value = 0;

      osc.connect(env);
      env.connect(output);

      osc.start(now);
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(ALARM_CAUTION_PEAK, now + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, now + ALARM_CAUTION_DURATION_SECONDS);
      osc.stop(now + ALARM_CAUTION_DURATION_SECONDS + 0.02);

      osc.onended = () => {
        osc.disconnect();
        env.disconnect();
      };
    }
  }

  /**
   * Play soft acknowledgment click for silence/acknowledge action.
   * Lower volume, shorter duration - tactile feedback for button press.
   */
  public playAckSilence(): void {
    const ctx = this.context;
    const output = this.getSoundGain('ackSilence');
    if (!ctx || !output) return;

    const now = ctx.currentTime;

    // Soft metallic click using oscillator + noise
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = ACK_SILENCE_FREQUENCY_HZ;

    const env = ctx.createGain();
    env.gain.value = 0;

    osc.connect(env);
    env.connect(output);

    osc.start(now);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(ACK_SILENCE_PEAK, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + ACK_SILENCE_DURATION_SECONDS);
    osc.stop(now + ACK_SILENCE_DURATION_SECONDS + 0.01);

    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };

    // Add a very brief high-frequency noise burst for tactile "click" texture
    this.emitNoiseBurst('ackSilence', {
      duration: ACK_SILENCE_DURATION_SECONDS * 0.6,
      filterType: 'highpass',
      filterFrequency: 3000,
      filterQ: 1.5,
      peak: ACK_SILENCE_PEAK * 0.5,
      attack: 0.0003,
    });
  }

  /** Stop every sound: sustained, scheduled, and one-shot. Does not close AudioContext. */
  public stopAll(): void {
    this.stopHum();
    this.stopHvac();
    this.stopTurbine();
    this.stopCoolantFlow();
    this.stopKlaxon();
    this.stopGeiger();
    this.stopRodDrive();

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
    // Update sustained sounds that use soundVolumes as a multiplier
    if (sound === 'hum') this.updateHumGain();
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