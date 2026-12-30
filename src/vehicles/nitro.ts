import { clamp } from '../shared/geometry';

export const NITRO_ACCELERATION_BOOST = 1.9;
export const NITRO_TOP_SPEED_BOOST = 1.4;

const DRAIN_PER_SECOND = 0.45;
const REFILL_PER_SECOND = 0.1;
/** An empty tank must refill this far before nitro can be lit again, so it never sputters. */
const RELIGHT_LEVEL = 0.2;

/** The nitro tank level, from 0 (empty) to 1 (full), after `seconds` of boosting or resting. */
export function nitroAfter(level: number, isBoosting: boolean, seconds: number): number {
  const rate = isBoosting ? -DRAIN_PER_SECOND : REFILL_PER_SECOND;
  return clamp(level + rate * seconds, 0, 1);
}

export function shouldBoost(wasBoosting: boolean, wantsBoost: boolean, level: number): boolean {
  if (!wantsBoost) return false;
  return wasBoosting ? level > 0 : level >= RELIGHT_LEVEL;
}
