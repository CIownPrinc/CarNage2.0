import type { ArenaMap } from '../arena/arenaMap';
import type { BotProfile } from '../bots/botSquad';
import { BotSquad } from '../bots/botSquad';
import { Match } from '../match/match';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import { vehicleSpec } from '../vehicles/vehicleCatalog';

/** A human taking part, as opposed to a bot. */
export interface PlayerSeat {
  readonly id: string;
  readonly name: string;
}

export interface RoundBoss {
  readonly id: string;
  readonly name: string;
  readonly vehicle: VehicleKind;
}

/** One round of play: a fresh match on one map, with the bots already deployed. */
export interface Round {
  readonly number: number;
  readonly match: Match;
  readonly bots: BotSquad;
  /** The bot handed a heavy vehicle this round, or null in a round without bots. */
  readonly boss: RoundBoss | null;
}

export interface RoundLineup {
  readonly players: readonly PlayerSeat[];
  readonly bots: readonly BotProfile[];
  /** Coins carried over from earlier rounds. Anyone missing starts with their default. */
  readonly coinsById: ReadonlyMap<string, number>;
}

const BOSS_VEHICLES: readonly VehicleKind[] = ['truck', 'tank'];

/** Starts round `number` (counting from 1) on `map`. */
export function startRound(
  map: ArenaMap,
  number: number,
  lineup: RoundLineup,
  random: () => number,
): Round {
  const match = new Match(map, random);
  for (const player of lineup.players) {
    match.addContestant({
      ...player,
      isBot: false,
      coins: lineup.coinsById.get(player.id) ?? 0,
    });
  }

  const boss = chooseBoss(lineup.bots, number);
  for (const bot of lineup.bots) {
    const saved = lineup.coinsById.get(bot.id) ?? bot.startingCoins;
    const price = bot.id === boss?.id ? vehicleSpec(boss.vehicle).cost : 0;
    match.addContestant({ id: bot.id, name: bot.name, isBot: true, coins: Math.max(saved, price) });
  }

  return {
    number,
    match,
    bots: new BotSquad(
      match,
      lineup.bots.map((bot) => bot.id),
    ),
    boss,
  };
}

/** A different bot each round gets a heavy vehicle, so there is always a big prize to hunt. */
function chooseBoss(bots: readonly BotProfile[], roundNumber: number): RoundBoss | null {
  const bot = bots[(roundNumber - 1) % Math.max(1, bots.length)];
  const vehicle = BOSS_VEHICLES[(roundNumber - 1) % BOSS_VEHICLES.length];
  return bot && vehicle ? { id: bot.id, name: bot.name, vehicle } : null;
}

export function coinsAfter(round: Round): Map<string, number> {
  return new Map(round.match.contestants.map((contestant) => [contestant.id, contestant.coins]));
}
