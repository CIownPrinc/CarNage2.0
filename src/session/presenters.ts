import type { ArenaMap } from '../arena/arenaMap';
import { pickupPlacements } from '../arena/arenaMap';
import type { EffectKind } from '../combat/powerUps';
import type { Nameplate, StatusReadout } from '../hud/hud';
import { hasBounty } from '../match/rewards';
import type { ContestantSnapshot, WorldSnapshot } from '../net/protocol';
import type { GameView, PickupSnapshot, VehicleSnapshot } from '../render/gameView';
import type { Vec3Tuple } from '../shared/geometry';
import { mixQuat, mixVec3 } from '../shared/geometry';
import { vehicleSpec } from '../vehicles/vehicleCatalog';

const NAMEPLATE_HEIGHT_ABOVE_ROOF = 1.2;
/** Which power-up to draw around a vehicle running several at once. */
const AURA_PRIORITY: readonly EffectKind[] = ['shield', 'fury', 'overdrive', 'magnet'];

/**
 * Smooths the gap between world snapshots and the display's frame rate by drawing every vehicle
 * part-way between its poses in the last two snapshots.
 */
export class MotionSmoother {
  private observed: WorldSnapshot | null = null;
  private previous = new Map<string, VehicleSnapshot>();
  private current: readonly VehicleSnapshot[] = [];

  /** Call whenever there might be a new snapshot. Repeats of the same one are ignored. */
  observe(snapshot: WorldSnapshot): void {
    if (snapshot === this.observed) return;
    this.observed = snapshot;
    this.previous = new Map(this.current.map((vehicle) => [vehicle.id, vehicle]));
    this.current = snapshot.contestants.flatMap(vehicleSnapshot);
  }

  /** `blend` is how far the display is between the last two snapshots, from 0 to 1. */
  vehicles(blend: number): VehicleSnapshot[] {
    return this.current.map((now) => {
      const before = this.previous.get(now.id);
      // A vehicle that has just spawned, or changed kind, has no earlier pose to blend from.
      if (before?.kind !== now.kind) return now;
      return {
        ...now,
        position: mixVec3(before.position, now.position, blend),
        quaternion: mixQuat(before.quaternion, now.quaternion, blend),
        steering: before.steering + (now.steering - before.steering) * blend,
        frontTravel: before.frontTravel + (now.frontTravel - before.frontTravel) * blend,
        rearTravel: before.rearTravel + (now.rearTravel - before.rearTravel) * blend,
      };
    });
  }

  reset(): void {
    this.observed = null;
    this.previous = new Map();
    this.current = [];
  }
}

function vehicleSnapshot(contestant: ContestantSnapshot): VehicleSnapshot[] {
  const { vehicle } = contestant;
  if (!vehicle) return [];
  const running = new Set(contestant.effects.map((effect) => effect.kind));
  return [
    {
      id: contestant.id,
      kind: vehicle.kind,
      position: vehicle.position,
      quaternion: vehicle.quaternion,
      forwardSpeed: vehicle.forwardSpeed,
      steering: vehicle.motion?.[0] ?? 0,
      frontTravel: vehicle.motion?.[1] ?? 0,
      rearTravel: vehicle.motion?.[2] ?? 0,
      slip: vehicle.motion?.[3] ?? 0,
      healthFraction: vehicle.health / vehicleSpec(vehicle.kind).health,
      isBoosting: contestant.isBoosting,
      aura: AURA_PRIORITY.find((kind) => running.has(kind)) ?? null,
    },
  ];
}

export function pickupSnapshots(map: ArenaMap, snapshot: WorldSnapshot): PickupSnapshot[] {
  return pickupPlacements(map).map((placement, id) => ({
    id,
    kind: placement.kind,
    position: [placement.spot.position.x, placement.spot.groundY, placement.spot.position.z],
    isAvailable: snapshot.pickupsAvailable[id] ?? false,
    isLocked:
      !(snapshot.pickupsAvailable[id] ?? false) &&
      placement.spot.opensWithSecondsRemaining !== undefined &&
      snapshot.secondsRemaining > placement.spot.opensWithSecondsRemaining,
  }));
}

export function statusReadout(contestant: ContestantSnapshot | undefined): StatusReadout | null {
  const vehicle = contestant?.vehicle;
  if (!contestant || !vehicle) return null;
  const spec = vehicleSpec(vehicle.kind);
  const hasOverdrive = contestant.effects.some((effect) => effect.kind === 'overdrive');
  return {
    name: contestant.name,
    health: vehicle.health,
    maxHealth: spec.health,
    segments: spec.healthbarSegments,
    nitro: hasOverdrive ? 1 : contestant.nitro,
    effects: contestant.effects,
  };
}

export interface NameplateContext {
  readonly snapshot: WorldSnapshot;
  readonly view: GameView;
  readonly vehicles: readonly VehicleSnapshot[];
  readonly selfId: string | null;
  readonly stickerOf: (contestantId: string) => string | null;
}

export function nameplates(context: NameplateContext): Nameplate[] {
  const { snapshot, view, vehicles, selfId, stickerOf } = context;
  const contestants = new Map(
    snapshot.contestants.map((contestant) => [contestant.id, contestant]),
  );
  const leadingScore = snapshot.contestants.reduce(
    (best, contestant) => Math.max(best, contestant.score),
    0,
  );

  return vehicles.flatMap((vehicle) => {
    const contestant = contestants.get(vehicle.id);
    if (!contestant) return [];
    const sticker = stickerOf(vehicle.id);
    const isSelf = vehicle.id === selfId;
    if (isSelf && sticker === null) return [];

    const roof: Vec3Tuple = [
      vehicle.position[0],
      vehicle.position[1] + vehicleSpec(vehicle.kind).handling.height + NAMEPLATE_HEIGHT_ABOVE_ROOF,
      vehicle.position[2],
    ];
    const point = view.toScreen(roof);
    if (!point.isInFront) return [];
    return [
      {
        id: vehicle.id,
        name: contestant.name,
        healthFraction: vehicle.healthFraction,
        x: point.x,
        y: point.y,
        distance: point.distance,
        isSelf,
        isLeader: leadingScore > 0 && contestant.score === leadingScore,
        hasBounty: hasBounty(contestant.streak),
        sticker,
      },
    ];
  });
}
