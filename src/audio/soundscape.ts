import { clamp } from '../shared/geometry';

export type SoundName =
  | 'thud'
  | 'crunch'
  | 'explosion'
  | 'coin'
  | 'heal'
  | 'crate'
  | 'shieldPing'
  | 'shockwave'
  | 'death'
  | 'fall'
  | 'click'
  | 'roundStart'
  | 'roundEnd'
  | 'streak'
  | 'emote';

export interface SoundPlacement {
  /** 0 is silent, 1 is full volume. */
  readonly volume?: number;
  /** -1 is hard left, +1 is hard right. */
  readonly pan?: number;
}

/** What the player's own vehicle is doing, for the continuous engine and wind sounds. */
export interface DrivingSound {
  readonly speedFraction: number;
  readonly throttle: number;
  readonly isBoosting: boolean;
  readonly mass: number;
  readonly tyreSlip: number;
}

interface Sweep {
  readonly from: number;
  readonly to: number;
}

interface ToneRecipe {
  readonly wave: OscillatorType;
  readonly pitch: Sweep;
  readonly seconds: number;
  readonly gain: number;
  readonly delay?: number;
}

interface NoiseRecipe {
  readonly filter: BiquadFilterType;
  readonly cutoff: Sweep;
  readonly seconds: number;
  readonly gain: number;
  readonly delay?: number;
}

interface SoundRecipe {
  readonly tones?: readonly ToneRecipe[];
  readonly noises?: readonly NoiseRecipe[];
}

function notes(
  wave: OscillatorType,
  pitches: readonly number[],
  step: number,
  seconds: number,
  gain: number,
): ToneRecipe[] {
  return pitches.map((pitch, index) => ({
    wave,
    pitch: { from: pitch, to: pitch },
    seconds,
    gain,
    delay: index * step,
  }));
}

/** Every sound is synthesised from oscillators and filtered noise, so there are no audio files. */
const RECIPES: Readonly<Record<SoundName, SoundRecipe>> = {
  thud: {
    tones: [{ wave: 'sine', pitch: { from: 110, to: 45 }, seconds: 0.18, gain: 0.5 }],
    noises: [{ filter: 'lowpass', cutoff: { from: 500, to: 120 }, seconds: 0.12, gain: 0.35 }],
  },
  crunch: {
    tones: [{ wave: 'sine', pitch: { from: 130, to: 40 }, seconds: 0.25, gain: 0.6 }],
    noises: [
      { filter: 'bandpass', cutoff: { from: 2400, to: 700 }, seconds: 0.2, gain: 0.5 },
      { filter: 'lowpass', cutoff: { from: 700, to: 100 }, seconds: 0.3, gain: 0.4 },
    ],
  },
  explosion: {
    tones: [{ wave: 'sine', pitch: { from: 85, to: 24 }, seconds: 0.9, gain: 0.8 }],
    noises: [
      { filter: 'lowpass', cutoff: { from: 1800, to: 60 }, seconds: 1.3, gain: 0.8 },
      { filter: 'bandpass', cutoff: { from: 3000, to: 900 }, seconds: 0.25, gain: 0.3 },
    ],
  },
  coin: { tones: notes('triangle', [988, 1319], 0.07, 0.12, 0.13) },
  heal: { tones: notes('sine', [523, 659, 784, 1047], 0.07, 0.2, 0.2) },
  crate: { tones: notes('triangle', [392, 494, 587, 784, 988], 0.055, 0.14, 0.14) },
  shieldPing: {
    tones: [
      { wave: 'sine', pitch: { from: 1760, to: 1700 }, seconds: 0.35, gain: 0.16 },
      { wave: 'sine', pitch: { from: 2640, to: 2500 }, seconds: 0.2, gain: 0.06 },
    ],
  },
  shockwave: {
    tones: [{ wave: 'sine', pitch: { from: 240, to: 30 }, seconds: 0.7, gain: 0.7 }],
    noises: [{ filter: 'bandpass', cutoff: { from: 300, to: 2400 }, seconds: 0.5, gain: 0.35 }],
  },
  death: {
    tones: [
      { wave: 'triangle', pitch: { from: 330, to: 55 }, seconds: 0.9, gain: 0.24 },
      { wave: 'sine', pitch: { from: 165, to: 40 }, seconds: 0.9, gain: 0.14 },
    ],
  },
  fall: { tones: [{ wave: 'sine', pitch: { from: 950, to: 160 }, seconds: 0.8, gain: 0.22 }] },
  click: { tones: [{ wave: 'triangle', pitch: { from: 660, to: 880 }, seconds: 0.06, gain: 0.1 }] },
  roundStart: {
    tones: [
      { wave: 'triangle', pitch: { from: 220, to: 220 }, seconds: 0.7, gain: 0.16 },
      { wave: 'triangle', pitch: { from: 277, to: 277 }, seconds: 0.7, gain: 0.13 },
      { wave: 'triangle', pitch: { from: 330, to: 330 }, seconds: 0.7, gain: 0.11 },
    ],
  },
  roundEnd: { tones: notes('triangle', [523, 659, 784, 1047, 784, 1047], 0.13, 0.3, 0.2) },
  streak: { tones: notes('triangle', [659, 784, 1047], 0.06, 0.14, 0.14) },
  emote: { tones: [{ wave: 'sine', pitch: { from: 520, to: 940 }, seconds: 0.1, gain: 0.18 }] },
};

const MASTER_VOLUME = 0.5;
/** Sounds fainter than this are not worth playing at all. */
const INAUDIBLE_VOLUME = 0.04;
const SMOOTHING_SECONDS = 0.08;
const ENGINE_IDLE_HERTZ = 46;
const ENGINE_RANGE_HERTZ = 115;
const NITRO_PITCH_BOOST = 1.3;
const CRICKET_DARKNESS = 0.6;

/** All game audio: one-shot effects plus the continuous engine, wind, nitro, and night sounds. */
export class Soundscape {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private engine: {
    pitch: AudioParam;
    subPitch: AudioParam;
    tone: AudioParam;
    level: AudioParam;
  } | null = null;
  private wind: AudioParam | null = null;
  private nitro: AudioParam | null = null;
  private tyre: AudioParam | null = null;
  private crickets: AudioParam | null = null;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Browsers only allow audio after a click or key press, so call this from one. */
  unlock(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
    this.master.connect(context.destination);
    this.noiseBuffer = createNoise(context);
    this.startEngine(context, this.master);
    this.startAmbience(context, this.master, this.noiseBuffer);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(
        this.muted ? 0 : MASTER_VOLUME,
        this.context.currentTime,
        SMOOTHING_SECONDS,
      );
    }
    return this.muted;
  }

  play(name: SoundName, placement: SoundPlacement = {}): void {
    const { context, master, noiseBuffer } = this;
    const volume = clamp(placement.volume ?? 1, 0, 1);
    if (!context || !master || !noiseBuffer || volume < INAUDIBLE_VOLUME) return;

    const output = context.createGain();
    output.gain.value = volume;
    const panner = context.createStereoPanner();
    panner.pan.value = clamp(placement.pan ?? 0, -1, 1);
    output.connect(panner).connect(master);

    const recipe = RECIPES[name];
    for (const tone of recipe.tones ?? []) playTone(context, output, tone);
    for (const noise of recipe.noises ?? []) playNoise(context, output, noiseBuffer, noise);
  }

  /** Call every frame. Pass null for `driving` while the player has no vehicle. */
  update(driving: DrivingSound | null, darkness: number): void {
    const { context, engine } = this;
    if (!context || !engine) return;
    const now = context.currentTime;
    const glide = (parameter: AudioParam | null, value: number): void => {
      parameter?.setTargetAtTime(value, now, SMOOTHING_SECONDS);
    };

    const speed = clamp(driving?.speedFraction ?? 0, 0, 1.5);
    const load = Math.abs(driving?.throttle ?? 0);
    const engineWeight = Math.min(1, (driving?.mass ?? 600) / 4500);
    const gearboxBand = Math.floor(Math.min(speed, 1) * 3);
    const rpm = speed - gearboxBand * 0.12;
    const pitch =
      (ENGINE_IDLE_HERTZ + ENGINE_RANGE_HERTZ * rpm + load * 10) *
      (1 - engineWeight * 0.27) *
      (driving?.isBoosting ? NITRO_PITCH_BOOST : 1);
    glide(engine.pitch, pitch);
    glide(engine.subPitch, pitch / 2);
    glide(engine.tone, 200 + 740 * speed + 220 * load);
    glide(engine.level, driving ? 0.026 + 0.036 * load : 0);
    glide(this.wind, 0.01 + (driving ? 0.035 * speed : 0));
    glide(this.nitro, driving?.isBoosting ? 0.045 : 0);
    glide(this.tyre, Math.max(0, (driving?.tyreSlip ?? 0) - 0.16) * Math.min(speed, 1) * 0.15);
    glide(this.crickets, darkness > CRICKET_DARKNESS ? 0.006 : 0);
  }

  private startEngine(context: AudioContext, master: GainNode): void {
    const main = context.createOscillator();
    main.type = 'sawtooth';
    const sub = context.createOscillator();
    sub.type = 'triangle';
    const tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    const level = context.createGain();
    level.gain.value = 0;

    main.connect(tone);
    sub.connect(tone);
    tone.connect(level).connect(master);
    main.start();
    sub.start();
    this.engine = {
      pitch: main.frequency,
      subPitch: sub.frequency,
      tone: tone.frequency,
      level: level.gain,
    };
  }

  private startAmbience(context: AudioContext, master: GainNode, noise: AudioBuffer): void {
    this.wind = loopNoise(context, master, noise, 'bandpass', 480);
    this.nitro = loopNoise(context, master, noise, 'highpass', 2600);
    this.tyre = loopNoise(context, master, noise, 'bandpass', 1850);

    // Crickets: a high tone chopped on and off by a fast, square-wave tremolo.
    const chirp = context.createOscillator();
    chirp.frequency.value = 4300;
    const tremolo = context.createOscillator();
    tremolo.type = 'square';
    tremolo.frequency.value = 13;
    const depth = context.createGain();
    depth.gain.value = 0.5;
    const chopper = context.createGain();
    chopper.gain.value = 0.5;
    const level = context.createGain();
    level.gain.value = 0;
    tremolo.connect(depth).connect(chopper.gain);
    chirp.connect(chopper).connect(level).connect(master);
    chirp.start();
    tremolo.start();
    this.crickets = level.gain;
  }
}

function createNoise(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  return buffer;
}

/** A continuous filtered noise source. Returns its volume control, which starts silent. */
function loopNoise(
  context: AudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  filterType: BiquadFilterType,
  cutoff: number,
): AudioParam {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = cutoff;
  const level = context.createGain();
  level.gain.value = 0;
  source.connect(filter).connect(level).connect(destination);
  source.start();
  return level.gain;
}

function playTone(context: AudioContext, destination: AudioNode, recipe: ToneRecipe): void {
  const start = context.currentTime + (recipe.delay ?? 0);
  const end = start + recipe.seconds;
  const oscillator = context.createOscillator();
  oscillator.type = recipe.wave;
  sweep(oscillator.frequency, recipe.pitch, start, end);

  oscillator.connect(fadingGain(context, recipe.gain, start, end)).connect(destination);
  oscillator.start(start);
  oscillator.stop(end);
}

function playNoise(
  context: AudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  recipe: NoiseRecipe,
): void {
  const start = context.currentTime + (recipe.delay ?? 0);
  const end = start + recipe.seconds;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = recipe.filter;
  sweep(filter.frequency, recipe.cutoff, start, end);

  source
    .connect(filter)
    .connect(fadingGain(context, recipe.gain, start, end))
    .connect(destination);
  source.start(start, Math.random());
  source.stop(end);
}

function sweep(parameter: AudioParam, range: Sweep, start: number, end: number): void {
  parameter.setValueAtTime(range.from, start);
  parameter.exponentialRampToValueAtTime(Math.max(1, range.to), end);
}

function fadingGain(context: AudioContext, peak: number, start: number, end: number): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(peak, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  return gain;
}
