import { clamp } from '../shared/geometry';

/** Power-ups that last for a while once collected. */
export type EffectKind = 'shield' | 'fury' | 'overdrive' | 'magnet';

/** Everything a mystery crate can contain. The last two act instantly. */
export type PowerUpKind = EffectKind | 'shockwave' | 'jackpot';

export type ActiveEffects = ReadonlyMap<EffectKind, number>;

export const POWER_UP_KINDS: readonly PowerUpKind[] = [
  'shield',
  'fury',
  'overdrive',
  'magnet',
  'shockwave',
  'jackpot',
];

export const EFFECT_SECONDS: Readonly<Record<EffectKind, number>> = {
  shield: 6,
  fury: 10,
  overdrive: 7,
  magnet: 12,
};

/** Fresh vehicles are briefly invulnerable so nobody is destroyed the moment they land. */
export const SPAWN_SHIELD_SECONDS = 2.5;
export const FURY_DAMAGE_MULTIPLIER = 2;
export const MAGNET_REACH = 16;
export const JACKPOT_COINS = 100;
export const SHOCKWAVE_RADIUS = 18;
export const SHOCKWAVE_DAMAGE = 30;
/** Metres per second added to a vehicle standing at the centre of a shockwave. */
export const SHOCKWAVE_PUSH_SPEED = 17;

export function isEffect(kind: PowerUpKind): kind is EffectKind {
  return kind in EFFECT_SECONDS;
}

export function randomPowerUp(random: () => number): PowerUpKind {
  const index = Math.min(POWER_UP_KINDS.length - 1, Math.floor(random() * POWER_UP_KINDS.length));
  return POWER_UP_KINDS[index] ?? 'shield';
}

export function damageDealtMultiplier(effects: ActiveEffects): number {
  return effects.has('fury') ? FURY_DAMAGE_MULTIPLIER : 1;
}

export function damageTakenMultiplier(effects: ActiveEffects): number {
  return effects.has('shield') ? 0 : 1;
}

/** The effects still running after `seconds` have passed. */
export function effectsAfter(effects: ActiveEffects, seconds: number): Map<EffectKind, number> {
  const remaining = new Map<EffectKind, number>();
  for (const [kind, secondsLeft] of effects) {
    if (secondsLeft > seconds) remaining.set(kind, secondsLeft - seconds);
  }
  return remaining;
}

/** 1 at the centre of a shockwave, fading to 0 at its edge. */
export function shockwaveStrength(distance: number): number {
  return clamp(1 - distance / SHOCKWAVE_RADIUS, 0, 1);
}
