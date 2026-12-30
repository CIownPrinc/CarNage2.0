import type { ArenaMap } from '../arena/arenaMap';
import { ARENA_BOUNDS, moundFootprint, pillarFootprints, trenchExits } from '../arena/arenaMap';
import type { Contestant, Match, PickupKind } from '../match/match';
import type { PlanarPoint } from '../shared/geometry';
import type { DriveControls } from '../vehicles/driveControls';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import { priciestAffordableVehicle } from '../vehicles/vehicleCatalog';
import type { BotTerrain, BotView } from './botBrain';
import { BotDriver } from './botDriver';

export interface BotProfile {
  readonly id: string;
  readonly name: string;
  /** Seeds the arena with a mix of vehicles instead of seven Beetles. */
  readonly startingCoins: number;
}

export const BOT_ROSTER: readonly BotProfile[] = [
  { id: 'bot-0', name: 'Rusty', startingCoins: 0 },
  { id: 'bot-1', name: 'Gearhead', startingCoins: 150 },
  { id: 'bot-2', name: 'Piston Pete', startingCoins: 0 },
  { id: 'bot-3', name: 'Mad Axle', startingCoins: 225 },
  { id: 'bot-4', name: 'Crankshaft', startingCoins: 0 },
  { id: 'bot-5', name: 'Diesel Dan', startingCoins: 500 },
  { id: 'bot-6', name: 'Skidmark', startingCoins: 150 },
];

const RESPAWN_DELAY_SECONDS = 3;

/** Drives the bots of one match and puts them back in after they are destroyed. */
export class BotSquad {
  private readonly drivers = new Map<string, BotDriver>();
  private readonly controls = new Map<string, DriveControls>();
  private readonly terrain: BotTerrain;

  /** `botIds` must already be contestants of `match`. */
  constructor(
    private readonly match: Match,
    botIds: readonly string[],
  ) {
    this.terrain = terrainOf(match.map);
    for (const id of botIds) {
      this.drivers.set(id, new BotDriver());
      this.deploy(id);
    }
  }

  reclaimSeat(bossId: string | undefined): void {
    const ids = [...this.drivers.keys()].reverse();
    const removedId = ids.find((id) => id !== bossId) ?? ids[0];
    if (removedId === undefined) return;

    this.match.removeContestant(removedId);
    this.drivers.delete(removedId);
    this.controls.delete(removedId);
  }

  /** Call once per simulation step, before stepping the match. */
  think(): void {
    for (const [id, driver] of this.drivers) {
      const bot = this.match.contestant(id);
      if (!bot.rig && bot.secondsWithoutVehicle >= RESPAWN_DELAY_SECONDS) this.deploy(id);
      this.controls.set(
        id,
        bot.rig ? driver.controls(this.viewFor(bot), this.terrain) : IDLE_CONTROLS,
      );
    }
  }

  controlsFor(id: string): DriveControls {
    return this.controls.get(id) ?? IDLE_CONTROLS;
  }

  private deploy(id: string): void {
    this.match.spawn(id, priciestAffordableVehicle(this.match.contestant(id).coins));
  }

  private viewFor(bot: Contestant): BotView {
    const rig = bot.rig;
    if (!rig) throw new Error(`Bot "${bot.id}" has no vehicle to look out of.`);
    return {
      position: rig.position(),
      heading: rig.heading(),
      speed: rig.forwardSpeed(),
      healthFraction: bot.health / rig.spec.health,
      nitro: bot.nitro,
      rivals: this.match.contestants.flatMap((other) => {
        if (!other.rig || other.id === bot.id) return [];
        const { x, z } = other.rig.body.velocity;
        return [{ ...other.rig.position(), velocity: { x, z } }];
      }),
      healPickups: this.availablePickups('heal'),
      cratePickups: this.availablePickups('crate'),
      coinPickups: this.availablePickups('coin'),
    };
  }

  private availablePickups(kind: PickupKind): PlanarPoint[] {
    return this.match.pickups
      .filter((pickup) => pickup.kind === kind && pickup.isAvailable)
      .map((pickup) => pickup.spot.position);
  }
}

function terrainOf(map: ArenaMap): BotTerrain {
  return {
    bounds: ARENA_BOUNDS,
    hazards: [...map.pits, ...map.trenches.map((trench) => trench.rect)],
    obstacles: [...map.mounds.map(moundFootprint), ...map.overpasses.flatMap(pillarFootprints)],
    trenches: map.trenches.map((trench) => ({ rect: trench.rect, exits: trenchExits(trench) })),
  };
}
