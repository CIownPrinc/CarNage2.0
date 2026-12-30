const STREAK_BONUS_PER_KILL = 0.25;
const MAX_STREAK_MULTIPLIER = 2;
/** A victim on at least this many kills in one life carries a bounty. */
const BOUNTY_STREAK = 3;
const BOUNTY_PER_STREAK_KILL = 40;
const PODIUM_PRIZES = [300, 150, 75] as const;

export interface KillPayout {
  /** The victim's kill reward, scaled by the killer's streak. */
  readonly reward: number;
  /** Extra coins for ending the victim's streak. */
  readonly bounty: number;
}

/** `killerStreak` counts this kill, so a first kill has a streak of 1 and no bonus. */
export function killPayout(
  killReward: number,
  killerStreak: number,
  victimStreak: number,
): KillPayout {
  const multiplier = Math.min(
    MAX_STREAK_MULTIPLIER,
    1 + STREAK_BONUS_PER_KILL * (Math.max(1, killerStreak) - 1),
  );
  return {
    reward: Math.round(killReward * multiplier),
    bounty: victimStreak >= BOUNTY_STREAK ? BOUNTY_PER_STREAK_KILL * victimStreak : 0,
  };
}

export function hasBounty(streak: number): boolean {
  return streak >= BOUNTY_STREAK;
}

/** Split the prize slots a tie occupies into equal whole-coin awards. */
export function podiumPrize(rank: number, tiedDrivers = 1): number {
  if (rank < 1 || tiedDrivers < 1) return 0;
  const occupiedPrizes = PODIUM_PRIZES.slice(rank - 1, rank - 1 + tiedDrivers);
  return Math.floor(
    occupiedPrizes.reduce<number>((total, prize) => total + prize, 0) / tiedDrivers,
  );
}

export interface PodiumPlace {
  readonly contestantId: string;
  readonly rank: number;
  readonly prize: number;
}

export function podiumForScores(entries: readonly LeaderboardEntry[]): PodiumPlace[] {
  const winners = rankByScore(entries).filter(
    ({ rank, score }) => rank <= PODIUM_PRIZES.length && score > 0,
  );
  const tiedDriversByRank = new Map<number, number>();
  for (const { rank } of winners)
    tiedDriversByRank.set(rank, (tiedDriversByRank.get(rank) ?? 0) + 1);
  return winners.map(({ id, rank }) => ({
    contestantId: id,
    rank,
    prize: podiumPrize(rank, tiedDriversByRank.get(rank)),
  }));
}

const STREAK_TITLES: Readonly<Record<number, string>> = {
  2: 'Double kill',
  3: 'Triple kill',
  4: 'Rampage',
  5: 'Unstoppable',
};
const TOP_STREAK_TITLE = 'Carnage';

/** The announcement a streak earns, or null for a first kill. */
export function streakTitle(streak: number): string | null {
  if (streak < 2) return null;
  return STREAK_TITLES[streak] ?? TOP_STREAK_TITLE;
}
import type { LeaderboardEntry } from './leaderboard';
import { rankByScore } from './leaderboard';
