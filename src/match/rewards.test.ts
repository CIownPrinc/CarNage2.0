import { describe, expect, it } from 'vitest';
import { hasBounty, killPayout, podiumForScores, podiumPrize, streakTitle } from './rewards';

describe('killPayout', () => {
  it('pays the plain kill reward for a first kill', () => {
    expect(killPayout(60, 1, 0)).toEqual({ reward: 60, bounty: 0 });
  });

  it('pays more with each kill of a streak', () => {
    expect(killPayout(60, 2, 0).reward).toBe(75);
    expect(killPayout(60, 3, 0).reward).toBe(90);
  });

  it('stops growing at double the reward', () => {
    expect(killPayout(60, 5, 0).reward).toBe(120);
    expect(killPayout(60, 50, 0).reward).toBe(120);
  });

  it('adds a bounty for ending a streak of three or more', () => {
    expect(killPayout(60, 1, 2).bounty).toBe(0);
    expect(killPayout(60, 1, 3).bounty).toBe(120);
    expect(killPayout(60, 1, 5).bounty).toBe(200);
  });
});

describe('hasBounty', () => {
  it('starts at a streak of three', () => {
    expect(hasBounty(2)).toBe(false);
    expect(hasBounty(3)).toBe(true);
  });
});

describe('podiumPrize', () => {
  it('rewards the top three, best first', () => {
    expect(podiumPrize(1)).toBeGreaterThan(podiumPrize(2));
    expect(podiumPrize(2)).toBeGreaterThan(podiumPrize(3));
    expect(podiumPrize(3)).toBeGreaterThan(0);
  });

  it('pays nothing below the podium', () => {
    expect(podiumPrize(4)).toBe(0);
  });

  it('splits the occupied prize slots equally among tied players', () => {
    expect(podiumPrize(1, 2)).toBe(225);
    expect(podiumPrize(2, 2)).toBe(112);
    expect(podiumPrize(3, 2)).toBe(37);
  });
});

describe('podiumForScores', () => {
  it('recognizes everyone tied at the last paid rank and excludes lower scores', () => {
    const entries = [
      { id: 'ada', name: 'Ada', score: 300 },
      { id: 'bo', name: 'Bo', score: 290 },
      { id: 'cy', name: 'Cy', score: 50.004 },
      { id: 'di', name: 'Di', score: 50.003 },
      { id: 'ed', name: 'Ed', score: 20 },
    ];

    expect(podiumForScores(entries)).toEqual([
      { contestantId: 'ada', rank: 1, prize: 300 },
      { contestantId: 'bo', rank: 2, prize: 150 },
      { contestantId: 'cy', rank: 3, prize: 37 },
      { contestantId: 'di', rank: 3, prize: 37 },
    ]);
  });

  it('awards no coins when nobody posted a positive score', () => {
    expect(podiumForScores([{ id: 'ada', name: 'Ada', score: 0 }])).toEqual([]);
  });
});

describe('streakTitle', () => {
  it('says nothing for a first kill', () => {
    expect(streakTitle(1)).toBeNull();
  });

  it('names each step of a streak', () => {
    expect(streakTitle(2)).toBe('Double kill');
    expect(streakTitle(4)).toBe('Rampage');
  });

  it('uses the top title beyond the named steps', () => {
    expect(streakTitle(9)).toBe('Carnage');
  });
});
