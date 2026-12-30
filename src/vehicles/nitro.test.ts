import { describe, expect, it } from 'vitest';
import { nitroAfter, shouldBoost } from './nitro';

describe('nitroAfter', () => {
  it('drains while boosting', () => {
    expect(nitroAfter(1, true, 1)).toBeLessThan(1);
  });

  it('refills while resting, more slowly than it drains', () => {
    const drained = 1 - nitroAfter(1, true, 1);
    const refilled = nitroAfter(0, false, 1);
    expect(refilled).toBeGreaterThan(0);
    expect(refilled).toBeLessThan(drained);
  });

  it('never leaves the range from empty to full', () => {
    expect(nitroAfter(0.1, true, 60)).toBe(0);
    expect(nitroAfter(0.9, false, 60)).toBe(1);
  });
});

describe('shouldBoost', () => {
  it('never boosts unasked', () => {
    expect(shouldBoost(true, false, 1)).toBe(false);
  });

  it('lights with a healthy tank', () => {
    expect(shouldBoost(false, true, 0.5)).toBe(true);
  });

  it('keeps burning down to the last drop', () => {
    expect(shouldBoost(true, true, 0.01)).toBe(true);
    expect(shouldBoost(true, true, 0)).toBe(false);
  });

  it('refuses to relight a nearly empty tank', () => {
    expect(shouldBoost(false, true, 0.05)).toBe(false);
  });
});
