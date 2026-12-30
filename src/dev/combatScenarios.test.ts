import { describe, expect, it } from 'vitest';
import { measureCombat } from './combatScenarios';

describe('authoritative combat scenarios', () => {
  it('replays the same scripted impacts from the same seed', () => {
    const first = measureCombat(513);
    expect(measureCombat(513)).toEqual(first);
    expect(measureCombat(514).setup).not.toEqual(first.setup);
  });

  it('distinguishes a powered broadside, a mutual elimination, and a passive bumper', () => {
    const { broadside, headOn, parkedBumper } = measureCombat(513);

    expect(broadside.hits.map(({ attacker, victim }) => ({ attacker, victim }))).toEqual([
      { attacker: 'ram', victim: 'target' },
    ]);
    expect(broadside.hits[0]?.damage).toBeGreaterThan(20);
    expect(broadside.hits[0]?.tick).toBeGreaterThan(0);
    expect(broadside.eliminations).toHaveLength(0);

    expect(headOn.hits.map((hit) => hit.attacker).sort()).toEqual(['ram', 'target']);
    expect(headOn.eliminations.map((entry) => entry.killer).sort()).toEqual(['ram', 'target']);
    expect(headOn.ram.score).toBe(headOn.target.score);

    expect(parkedBumper.ram.travel).toBeGreaterThan(1);
    expect(parkedBumper.hits).toHaveLength(0);
  });
});
