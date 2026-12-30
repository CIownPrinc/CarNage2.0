import type { Vec3Tuple } from '../shared/geometry';

/** How the sky and lights look at one moment of the day. Colours are 0xRRGGBB. */
export interface Daylight {
  readonly skyTop: number;
  readonly skyHorizon: number;
  readonly fog: number;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly ambientIntensity: number;
  /** Unit vector pointing from the ground toward the sun, or the moon at night. */
  readonly towardSun: Vec3Tuple;
  /** 0 in full daylight, 1 in the middle of the night. */
  readonly darkness: number;
}

/** Real seconds for one full day and night. */
export const DAY_LENGTH_SECONDS = 240;
/** Start in the afternoon, so the first sunset arrives within the first round. */
export const STARTING_TIME_OF_DAY = 0.12;

interface Keyframe extends Omit<Daylight, 'towardSun'> {
  /** Position in the day, from 0 (noon) around to 1 (the next noon). */
  readonly at: number;
}

const NOON: Omit<Keyframe, 'at'> = {
  skyTop: 0x1f7f93,
  skyHorizon: 0xecd8a8,
  fog: 0xc3cbb6,
  sunColor: 0xfff0d2,
  sunIntensity: 1.9,
  ambientIntensity: 1.1,
  darkness: 0,
};

const NIGHT: Omit<Keyframe, 'at'> = {
  skyTop: 0x050a1c,
  skyHorizon: 0x1b2440,
  fog: 0x141a2c,
  sunColor: 0x8fa8ff,
  sunIntensity: 0.45,
  ambientIntensity: 0.38,
  darkness: 1,
};

const KEYFRAMES: readonly Keyframe[] = [
  { at: 0, ...NOON },
  { at: 0.28, ...NOON, skyHorizon: 0xf2cf9a },
  {
    at: 0.4,
    skyTop: 0x35508c,
    skyHorizon: 0xff9a4d,
    fog: 0xd49a78,
    sunColor: 0xff9c5a,
    sunIntensity: 1.3,
    ambientIntensity: 0.8,
    darkness: 0.35,
  },
  { at: 0.5, ...NIGHT, skyHorizon: 0x4a2f52, fog: 0x2a2238, darkness: 0.85 },
  { at: 0.58, ...NIGHT },
  { at: 0.8, ...NIGHT },
  {
    at: 0.9,
    skyTop: 0x3b5a92,
    skyHorizon: 0xffb38a,
    fog: 0xcfa797,
    sunColor: 0xffc49a,
    sunIntensity: 1.2,
    ambientIntensity: 0.75,
    darkness: 0.35,
  },
  { at: 1, ...NOON },
];

const SUN_TILT = 0.45;
const MIN_SUN_ELEVATION = 0.3;

/** `timeOfDay` runs from 0 (noon) through 0.5 (nightfall) and wraps at 1. */
export function daylightAt(timeOfDay: number): Daylight {
  const time = ((timeOfDay % 1) + 1) % 1;
  const nextIndex = Math.max(
    1,
    KEYFRAMES.findIndex((keyframe) => keyframe.at >= time),
  );
  const from = KEYFRAMES[nextIndex - 1] ?? KEYFRAMES[0];
  const to = KEYFRAMES[nextIndex] ?? from;
  if (!from || !to) throw new Error('The day cycle has no keyframes.');

  const blend = to.at === from.at ? 0 : (time - from.at) / (to.at - from.at);
  return {
    skyTop: mixColor(from.skyTop, to.skyTop, blend),
    skyHorizon: mixColor(from.skyHorizon, to.skyHorizon, blend),
    fog: mixColor(from.fog, to.fog, blend),
    sunColor: mixColor(from.sunColor, to.sunColor, blend),
    sunIntensity: mix(from.sunIntensity, to.sunIntensity, blend),
    ambientIntensity: mix(from.ambientIntensity, to.ambientIntensity, blend),
    darkness: mix(from.darkness, to.darkness, blend),
    towardSun: towardSunAt(time),
  };
}

export function timeOfDayAfter(timeOfDay: number, seconds: number): number {
  return (timeOfDay + seconds / DAY_LENGTH_SECONDS) % 1;
}

/** The light swings across the sky twice a day: once as the sun, once as the moon. */
function towardSunAt(time: number): Vec3Tuple {
  const swing = Math.cos(time * Math.PI * 4);
  const elevation = MIN_SUN_ELEVATION + (1 - MIN_SUN_ELEVATION) * ((swing + 1) / 2);
  const azimuth = time * Math.PI * 2 + SUN_TILT;
  const horizontal = Math.sqrt(1 - elevation * elevation);
  return [Math.cos(azimuth) * horizontal, elevation, Math.sin(azimuth) * horizontal];
}

function mix(from: number, to: number, blend: number): number {
  return from + (to - from) * blend;
}

function mixColor(from: number, to: number, blend: number): number {
  const channel = (shift: number): number =>
    Math.round(mix((from >> shift) & 0xff, (to >> shift) & 0xff, blend)) << shift;
  return channel(16) | channel(8) | channel(0);
}
