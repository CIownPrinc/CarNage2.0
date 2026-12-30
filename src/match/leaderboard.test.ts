import { describe, expect, it } from 'vitest';
import { leaderboardRows } from './leaderboard';

const entries = [
  { id: 'a', name: 'Ada', score: 10 },
  { id: 'b', name: 'Bo', score: 400 },
  { id: 'c', name: 'Cy', score: 0 },
  { id: 'd', name: 'Di', score: 0 },
  { id: 'e', name: 'Ed', score: 160 },
  { id: 'f', name: 'Flo', score: 90 },
];

describe('leaderboardRows', () => {
  it('orders by score, highest first', () => {
    const rows = leaderboardRows(entries, 'b', 3);
    expect(rows.map((row) => row.name)).toEqual(['Bo', 'Ed', 'Flo']);
    expect(rows.map((row) => row.rank)).toEqual([1, 2, 3]);
  });

  it('gives tied scores the same rank', () => {
    const rows = leaderboardRows(entries, 'b', 6);
    expect(rows.slice(4).map((row) => row.rank)).toEqual([5, 5]);
  });

  it('agrees with the score precision shown to players', () => {
    const rows = leaderboardRows(
      [
        { id: 'a', name: 'Ada', score: 92.001 },
        { id: 'b', name: 'Bo', score: 92.004 },
        { id: 'c', name: 'Cy', score: 90 },
      ],
      'b',
      3,
    );

    expect(rows.map(({ id, score, rank }) => ({ id, score, rank }))).toEqual([
      { id: 'a', score: 92, rank: 1 },
      { id: 'b', score: 92, rank: 1 },
      { id: 'c', score: 90, rank: 3 },
    ]);
  });

  it('shows both tied rows when the leaderboard cutoff falls within their rank', () => {
    const rows = leaderboardRows(entries, 'b', 5);

    expect(rows.map((row) => row.id)).toEqual(['b', 'e', 'f', 'a', 'c', 'd']);
    expect(rows.slice(-2).map((row) => row.rank)).toEqual([5, 5]);
  });

  it('keeps a tied group visible when pinning a lower player', () => {
    const rows = leaderboardRows(
      [
        { id: 'a', name: 'Ada', score: 90 },
        { id: 'b', name: 'Bo', score: 90 },
        { id: 'c', name: 'Cy', score: 0 },
      ],
      'c',
      2,
    );

    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c']);
    expect(rows.map((row) => row.rank)).toEqual([1, 1, 3]);
  });

  it('shows anyone tied with a pinned player at the same rank', () => {
    const rows = leaderboardRows(entries, 'c', 3);

    expect(rows.map((row) => row.id)).toEqual(['b', 'e', 'c', 'd']);
    expect(rows.slice(-2).map((row) => row.rank)).toEqual([5, 5]);
  });

  it('marks the row belonging to self', () => {
    const rows = leaderboardRows(entries, 'e', 3);
    expect(rows.filter((row) => row.isSelf).map((row) => row.id)).toEqual(['e']);
  });

  it('pins self to the last row when they are off the board', () => {
    const rows = leaderboardRows(entries, 'a', 3);
    expect(rows.map((row) => row.name)).toEqual(['Bo', 'Ed', 'Ada']);
    expect(rows[2]?.rank).toBe(4);
  });

  it('shows everyone when there are fewer entries than rows', () => {
    expect(leaderboardRows(entries.slice(0, 2), 'a', 5)).toHaveLength(2);
  });
});
