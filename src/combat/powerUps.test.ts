import { describe, expect, it } from 'vitest';
import type { EffectKind } from './powerUps';
import {
  damageDealtMultiplier,
  damageTakenMultiplier,
  effectsAfter,
  isEffect,
  POWER_UP_KINDS,
  randomPowerUp,
  SHOCKWAVE_RADIUS,
  shockwaveStrength,
} from './powerUps';

const none = new Map<EffectKind, number>();

describe('damage multipliers', () => {
  it('leave damage alone with no effects', () => {
    expect(damageDealtMultiplier(none)).toBe(1);
    expect(damageTakenMultiplier(none)).toBe(1);
  });

  it('double damage dealt under fury', () => {
    expect(damageDealtMultiplier(new Map([['fury', 3]]))).toBe(2);
  });

  it('block all damage taken under a shield', () => {
    expect(damageTakenMultiplier(new Map([['shield', 3]]))).toBe(0);
  });
});

describe('effectsAfter', () => {
  it('counts effects down', () => {
    expect(effectsAfter(new Map([['fury', 3]]), 1).get('fury')).toBe(2);
  });

  it('drops effects that have run out', () => {
    const remaining = effectsAfter(
      new Map<EffectKind, number>([
        ['fury', 0.5],
        ['shield', 4],
      ]),
      1,
    );
    expect([...remaining.keys()]).toEqual(['shield']);
  });
});

describe('randomPowerUp', () => {
  it('can produce every power-up', () => {
    const produced = POWER_UP_KINDS.map((_, index) =>
      randomPowerUp(() => index / POWER_UP_KINDS.length),
    );
    expect(new Set(produced).size).toBe(POWER_UP_KINDS.length);
  });

  it('copes with a random value of exactly 1', () => {
    expect(POWER_UP_KINDS).toContain(randomPowerUp(() => 1));
  });
});

describe('isEffect', () => {
  it('separates lasting effects from instant power-ups', () => {
    expect(isEffect('shield')).toBe(true);
    expect(isEffect('shockwave')).toBe(false);
    expect(isEffect('jackpot')).toBe(false);
  });
});

describe('shockwaveStrength', () => {
  it('is full at the centre and nothing at the edge', () => {
    expect(shockwaveStrength(0)).toBe(1);
    expect(shockwaveStrength(SHOCKWAVE_RADIUS)).toBe(0);
    expect(shockwaveStrength(SHOCKWAVE_RADIUS * 2)).toBe(0);
  });

  it('fades with distance', () => {
    expect(shockwaveStrength(SHOCKWAVE_RADIUS / 2)).toBeCloseTo(0.5);
  });
});
