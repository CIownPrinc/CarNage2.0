import { describe, expect, it } from 'vitest';
import { DAY_LENGTH_SECONDS, daylightAt, timeOfDayAfter } from './dayCycle';

describe('daylightAt', () => {
  it('is bright at noon and dark at midnight', () => {
    expect(daylightAt(0).darkness).toBe(0);
    expect(daylightAt(0.7).darkness).toBe(1);
    expect(daylightAt(0).sunIntensity).toBeGreaterThan(daylightAt(0.7).sunIntensity);
  });

  it('passes through a half-dark sunset on the way to night', () => {
    const sunset = daylightAt(0.4).darkness;
    expect(sunset).toBeGreaterThan(0);
    expect(sunset).toBeLessThan(1);
  });

  it('blends colours between keyframes rather than jumping', () => {
    const before = daylightAt(0.449).fog;
    const after = daylightAt(0.451).fog;
    const redShift = Math.abs((before >> 16) - (after >> 16));
    expect(redShift).toBeLessThan(8);
  });

  it('wraps around, so the end of the day matches the start', () => {
    expect(daylightAt(1)).toEqual(daylightAt(0));
    expect(daylightAt(1.25)).toEqual(daylightAt(0.25));
    expect(daylightAt(-0.25)).toEqual(daylightAt(0.75));
  });

  it('always keeps the light above the horizon and of unit length', () => {
    for (let time = 0; time < 1; time += 0.05) {
      const [x, y, z] = daylightAt(time).towardSun;
      expect(y).toBeGreaterThan(0.25);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1);
    }
  });
});

describe('timeOfDayAfter', () => {
  it('advances by the fraction of a day that has passed', () => {
    expect(timeOfDayAfter(0, DAY_LENGTH_SECONDS / 4)).toBeCloseTo(0.25);
  });

  it('wraps past the end of the day', () => {
    expect(timeOfDayAfter(0.9, DAY_LENGTH_SECONDS / 5)).toBeCloseTo(0.1);
  });
});
