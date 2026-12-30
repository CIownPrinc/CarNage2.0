export interface LeaderboardEntry {
  readonly id: string;
  readonly name: string;
  readonly score: number;
}

export interface RankedEntry extends LeaderboardEntry {
  readonly rank: number;
}

export interface LeaderboardRow extends RankedEntry {
  readonly isSelf: boolean;
}

const SCORE_PRECISION = 100;

/** Match results and the live board compare scores at the precision players see. */
export function standingsScore(score: number): number {
  return Math.round(score * SCORE_PRECISION) / SCORE_PRECISION;
}

export function rankByScore(entries: readonly LeaderboardEntry[]): RankedEntry[] {
  const sorted = entries
    .map(({ id, name, score }) => ({ id, name, score: standingsScore(score) }))
    .sort((a, b) => b.score - a.score);
  let rank = 0;
  let previousScore: number | undefined;
  return sorted.map((entry, index) => {
    if (entry.score !== previousScore) rank = index + 1;
    previousScore = entry.score;
    return { ...entry, rank };
  });
}

/**
 * Shows top ranks without splitting ties at the cutoff. Reserves room for the player's rank
 * when they are otherwise outside the board.
 */
export function leaderboardRows(
  entries: readonly LeaderboardEntry[],
  selfId: string,
  maxRows: number,
): LeaderboardRow[] {
  if (maxRows <= 0) return [];
  const ranked = rankByScore(entries).map((entry) => ({ ...entry, isSelf: entry.id === selfId }));
  const pinned = ranked.find((row) => row.isSelf && row.rank > maxRows);
  const cutoff = pinned ? maxRows - 1 : maxRows;
  return ranked.filter((row) => row.rank <= cutoff || row.rank === pinned?.rank);
}
