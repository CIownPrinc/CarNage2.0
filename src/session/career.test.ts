import { describe, expect, it } from 'vitest';
import { Career } from './career';

describe('local driver career', () => {
  it('records personal bests and unlocks mastery from credited knockouts', () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => {
        entries.set(key, value);
      },
    };
    const career = new Career(storage);
    const first = career.record({ knockouts: 2, damage: 45 });
    expect(first).toMatchObject({
      rounds: 1,
      knockouts: 2,
      bestKnockouts: 2,
      bestDamage: 45,
      title: 'Rookie',
    });
    career.record({ knockouts: 1, damage: 68 });
    expect(new Career(storage).record({ knockouts: 2, damage: 30 })).toEqual({
      rounds: 3,
      knockouts: 5,
      bestKnockouts: 2,
      bestDamage: 68,
      title: 'Panel Bender',
    });
  });

  it('recovers from bad saves and can track the current visit if saves are blocked', () => {
    const career = new Career({
      getItem: () => '{"rounds":-1}',
      setItem: () => {
        throw new Error('Storage blocked');
      },
    });
    expect(career.record({ knockouts: 0, damage: 11.7 })).toMatchObject({
      rounds: 1,
      bestDamage: 12,
    });
    expect(career.record({ knockouts: 1, damage: 5 })).toMatchObject({ rounds: 2, bestDamage: 12 });
  });
});
