import * as CANNON from 'cannon-es';
import type { ArenaMap, PickupKind, PickupSpot, SpawnPoint } from '../arena/arenaMap';
import {
  buildStaticBoxes,
  KILL_PLANE_Y,
  pickupPlacements,
  PIT_POINT_OF_NO_RETURN_Y,
  spawnPoints,
} from '../arena/arenaMap';
import type { StaticBox } from '../arena/staticBoxes';
import { isCrushing } from '../combat/crush';
import { bumperDamage, crushDamage, healthAfterDamage, ramImpactSpeed } from '../combat/damage';
import type { ActiveEffects, EffectKind, PowerUpKind } from '../combat/powerUps';
import {
  damageDealtMultiplier,
  damageTakenMultiplier,
  EFFECT_SECONDS,
  effectsAfter,
  isEffect,
  JACKPOT_COINS,
  MAGNET_REACH,
  randomPowerUp,
  SHOCKWAVE_DAMAGE,
  SHOCKWAVE_PUSH_SPEED,
  shockwaveStrength,
  SPAWN_SHIELD_SECONDS,
} from '../combat/powerUps';
import type { Vec3Tuple } from '../shared/geometry';
import { planarDistance, rectContains } from '../shared/geometry';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import type { DriveControls } from '../vehicles/driveControls';
import type { HandlingPreset } from '../vehicles/handlingPreset';
import { nitroAfter, shouldBoost } from '../vehicles/nitro';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import { canAfford, vehicleSpec } from '../vehicles/vehicleCatalog';
import { VehicleRig } from '../vehicles/vehicleRig';
import type { KillPayout, PodiumPlace } from './rewards';
import { killPayout, podiumForScores } from './rewards';

export type { PodiumPlace } from './rewards';

export interface ContestantProfile {
  readonly id: string;
  readonly name: string;
  readonly isBot: boolean;
  readonly coins: number;
}

/** A participant in the round. `rig` is null while they are waiting to respawn. */
export interface Contestant extends ContestantProfile {
  /** Damage dealt plus kill payouts this round. */
  readonly score: number;
  readonly health: number;
  readonly rig: VehicleRig | null;
  readonly secondsWithoutVehicle: number;
  /** Nitro tank level, from 0 to 1. */
  readonly nitro: number;
  readonly isBoosting: boolean;
  /** Seconds left on each running power-up. */
  readonly effects: ActiveEffects;
  /** Kills since this contestant last spawned. */
  readonly streak: number;
}

export type { PickupKind };

export interface Pickup {
  readonly id: number;
  readonly kind: PickupKind;
  readonly spot: PickupSpot;
  readonly isAvailable: boolean;
}

export type MatchEvent =
  | {
      readonly type: 'hit';
      readonly attackerId: string;
      readonly victimId: string;
      readonly victimKind: VehicleKind;
      readonly damage: number;
      /** True when a shield soaked up the whole hit. */
      readonly isBlocked: boolean;
      readonly position: Vec3Tuple;
    }
  | {
      readonly type: 'destroyed';
      readonly victimId: string;
      readonly victimKind: VehicleKind;
      readonly killerId: string | null;
      readonly killerStreak: number;
      readonly payout: KillPayout | null;
      readonly position: Vec3Tuple;
    }
  | {
      readonly type: 'pickup';
      readonly contestantId: string;
      readonly kind: PickupKind;
      readonly powerUp: PowerUpKind | null;
      readonly position: Vec3Tuple;
    }
  | { readonly type: 'shockwave'; readonly contestantId: string; readonly position: Vec3Tuple }
  | { readonly type: 'roundOver'; readonly podium: readonly PodiumPlace[] };

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };

interface ContestantState extends Mutable<Contestant> {
  effects: Map<EffectKind, number>;
  lastAttackerId: string | null;
  lastAttackedAt: number;
  secondsStuck: number;
}

type Driver = ContestantState & { rig: VehicleRig };

interface PickupState extends Mutable<Pickup> {
  availableAtSeconds: number;
}

interface BumperHit {
  readonly attackerId: string;
  readonly victimId: string;
  readonly impactSpeed: number;
  readonly damage: number;
  readonly position: Vec3Tuple;
}

interface CollideEvent {
  readonly body: CANNON.Body;
  readonly contact: CANNON.ContactEquation;
}

export const ROUND_SECONDS = 180;

const GRAVITY = 20;
const SOLVER_ITERATIONS = 12;

/** Guesses, since the original values are unknown. */
const COIN_VALUE = 25;
const HEAL_FRACTION = 0.4;
const RESPAWN_SECONDS: Readonly<Record<PickupKind, number>> = { coin: 12, heal: 25, crate: 18 };

/** How close to the vehicle's body a pickup has to be, allowing for the pickup's own size. */
const PICKUP_MARGIN = 2;
const PICKUP_VERTICAL_REACH = 4;
const REPEAT_HIT_COOLDOWN_SECONDS = 0.4;
/** A fall is credited to whoever hit the victim this recently. */
const KILL_CREDIT_SECONDS = 6;
const OVERTURNED_UPRIGHTNESS = 0.3;
const STUCK_SECONDS_BEFORE_RESCUE = 1.5;
const BEACHED_SPEED = 1;
const PIT_LIP_WIDTH = 3;
/** Spawn at one of this many points farthest from every live vehicle. */
const SAFE_SPAWN_CHOICES = 3;
/** A spawn point with no vehicle within this many metres is free to use. */
const ROOMY_SPAWN_CLEARANCE = 12;
const SHOCKWAVE_LIFT_SPEED = 6;

/** The authoritative simulation of one round: physics, combat, economy, and pickups. */
export class Match {
  readonly arenaBoxes: readonly StaticBox[];

  private readonly world = createWorld();
  private readonly chassisMaterial = new CANNON.Material('chassis');
  private readonly spawnPoints: readonly SpawnPoint[];
  private readonly contestantsById = new Map<string, ContestantState>();
  private readonly contestantIdByBody = new Map<CANNON.Body, string>();
  private readonly pickupStates: PickupState[];
  private readonly pendingBumperHits = new Map<string, BumperHit>();
  private readonly lastHitAtByPair = new Map<string, number>();
  private events: MatchEvent[] = [];
  private elapsedTicks = 0;
  private hasEnded = false;

  constructor(
    readonly map: ArenaMap,
    private readonly random: () => number,
    private readonly handlingPreset?: HandlingPreset,
  ) {
    this.arenaBoxes = buildStaticBoxes(map);
    this.spawnPoints = spawnPoints(map);
    this.pickupStates = createPickups(map);
    for (const box of this.arenaBoxes) this.world.addBody(createStaticBody(box));
  }

  get contestants(): readonly Contestant[] {
    return [...this.contestantsById.values()];
  }

  get pickups(): readonly Pickup[] {
    return this.pickupStates;
  }

  get secondsRemaining(): number {
    return Math.max(0, ROUND_SECONDS - this.elapsedSeconds);
  }

  private get elapsedSeconds(): number {
    return this.elapsedTicks * FIXED_TIMESTEP_SECONDS;
  }

  get isOver(): boolean {
    return this.hasEnded;
  }

  contestant(id: string): Contestant {
    return this.state(id);
  }

  addContestant(profile: ContestantProfile): void {
    this.contestantsById.set(profile.id, {
      ...profile,
      score: 0,
      health: 0,
      rig: null,
      secondsWithoutVehicle: 0,
      nitro: 1,
      isBoosting: false,
      effects: new Map(),
      streak: 0,
      lastAttackerId: null,
      lastAttackedAt: -Infinity,
      secondsStuck: 0,
    });
  }

  hasContestant(id: string): boolean {
    return this.contestantsById.has(id);
  }

  /** Takes a contestant out of the match, vehicle and all. Nobody is credited with a kill. */
  removeContestant(id: string): void {
    const contestant = this.contestantsById.get(id);
    if (!contestant) return;
    if (contestant.rig) {
      contestant.rig.removeFromWorld(this.world);
      this.contestantIdByBody.delete(contestant.rig.body);
    }
    this.contestantsById.delete(id);
  }

  /** Buys `kind` for the contestant and drops them into the arena. Returns whether it happened. */
  spawn(contestantId: string, kind: VehicleKind): boolean {
    const contestant = this.state(contestantId);
    if (this.hasEnded || contestant.rig || !canAfford(contestant.coins, kind)) return false;

    const spec = vehicleSpec(kind);
    const rig = new VehicleRig(spec, this.chassisMaterial, this.handlingPreset);
    const spawnPoint = this.chooseSpawnPoint();
    rig.placeAt(spawnPoint.position, 0, spawnPoint.heading);
    rig.addToWorld(this.world);
    rig.body.addEventListener('collide', (event: CollideEvent) => {
      this.recordBumperHit(contestantId, rig, event);
    });

    this.contestantIdByBody.set(rig.body, contestantId);
    contestant.coins -= spec.cost;
    contestant.health = spec.health;
    contestant.rig = rig;
    contestant.nitro = 1;
    contestant.isBoosting = false;
    contestant.streak = 0;
    contestant.effects = new Map([['shield', SPAWN_SHIELD_SECONDS]]);
    contestant.lastAttackerId = null;
    contestant.secondsStuck = 0;
    return true;
  }

  /** Advances the round by one fixed timestep. Does nothing once the round is over. */
  step(controlsFor: (contestantId: string) => DriveControls): void {
    if (this.hasEnded) return;

    for (const driver of this.drivers()) this.drive(driver, controlsFor(driver.id));
    this.world.step(FIXED_TIMESTEP_SECONDS);
    this.elapsedTicks++;

    this.resolveBumperHits();
    this.resolveCrushing();
    this.destroyFallenVehicles();
    this.rescueStuckVehicles();
    this.collectPickups();
    this.advanceContestantClocks();
    if (this.elapsedSeconds >= ROUND_SECONDS) this.finishRound();
  }

  /** Returns everything that happened since the last call. */
  drainEvents(): readonly MatchEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  private state(id: string): ContestantState {
    const contestant = this.contestantsById.get(id);
    if (!contestant) throw new Error(`No contestant with id "${id}" has joined this match.`);
    return contestant;
  }

  private drivers(): Driver[] {
    return [...this.contestantsById.values()].filter(
      (contestant): contestant is Driver => contestant.rig !== null,
    );
  }

  private drive(driver: Driver, controls: DriveControls): void {
    const wantsBoost = controls.boost && controls.throttle > 0 && controls.handbrake !== true;
    const hasOverdrive = driver.effects.has('overdrive');
    driver.isBoosting = hasOverdrive
      ? wantsBoost
      : shouldBoost(driver.isBoosting, wantsBoost, driver.nitro);
    if (!hasOverdrive) {
      driver.nitro = nitroAfter(driver.nitro, driver.isBoosting, FIXED_TIMESTEP_SECONDS);
    }
    driver.rig.drive(controls, driver.isBoosting);
  }

  /** Picks at random among the emptiest spawn points, never one that is already taken. */
  private chooseSpawnPoint(): SpawnPoint {
    const occupied = this.drivers().map((driver) => driver.rig.position());
    const clearance = (point: SpawnPoint): number =>
      Math.min(...occupied.map((position) => planarDistance(position, point.position)), Infinity);

    const emptiestFirst = [...this.spawnPoints].sort((a, b) => clearance(b) - clearance(a));
    const roomy = emptiestFirst
      .slice(0, SAFE_SPAWN_CHOICES)
      .filter((point) => clearance(point) >= ROOMY_SPAWN_CLEARANCE);
    const choice = roomy[Math.floor(this.random() * roomy.length)] ?? emptiestFirst[0];
    if (!choice) throw new Error(`The map "${this.map.name}" has no usable spawn points.`);
    return choice;
  }

  private recordBumperHit(attackerId: string, rig: VehicleRig, event: CollideEvent): void {
    const victimId = this.contestantIdByBody.get(event.body);
    if (victimId === undefined) return;

    const { contact: equation } = event;
    const attackerIsFirst = equation.bi === rig.body;
    if (!rig.isBumperShape(attackerIsFirst ? equation.si : equation.sj)) return;

    const forward = rig.forward();
    const impactSpeed = ramImpactSpeed(
      rig.body.velocity.dot(forward),
      rig.body.velocity.vsub(event.body.velocity).dot(forward),
      equation.getImpactVelocityAlongNormal(),
    );
    const rawDamage = bumperDamage(rig.spec, impactSpeed);
    if (rawDamage === 0) return;
    const key = pairKey(attackerId, victimId);
    if (impactSpeed <= (this.pendingBumperHits.get(key)?.impactSpeed ?? 0)) return;

    const contactOffset = attackerIsFirst ? equation.ri : equation.rj;
    const contact = rig.body.position.vadd(contactOffset);
    this.pendingBumperHits.set(key, {
      attackerId,
      victimId,
      impactSpeed,
      damage: this.scaleDamage(victimId, rawDamage, attackerId),
      position: [contact.x, contact.y, contact.z],
    });
  }

  private resolveBumperHits(): void {
    // Every recorded ram was valid before the solver ran, even if a counterhit destroys its driver.
    for (const [key, hit] of this.pendingBumperHits) {
      const lastHit = this.lastHitAtByPair.get(key) ?? -Infinity;
      if (this.elapsedSeconds - lastHit < REPEAT_HIT_COOLDOWN_SECONDS) continue;
      this.lastHitAtByPair.set(key, this.elapsedSeconds);
      this.strike(hit.victimId, hit.damage, hit.attackerId, hit.position);
    }
    this.pendingBumperHits.clear();
  }

  private resolveCrushing(): void {
    // Poses are taken up front: a vehicle destroyed part-way through no longer has one.
    const poses = this.drivers().map((driver) => ({
      id: driver.id,
      spec: driver.rig.spec,
      position: driver.rig.position(),
      height: driver.rig.height(),
    }));

    for (const upper of poses) {
      for (const lower of poses) {
        if (upper === lower || !isCrushing(upper, lower)) continue;
        const damage = this.scaleDamage(
          lower.id,
          crushDamage(upper.spec, FIXED_TIMESTEP_SECONDS),
          upper.id,
        );
        this.damage(lower.id, damage, upper.id);
      }
    }
  }

  /** A single blow worth announcing: applies the damage and reports it as a hit. */
  private strike(victimId: string, amount: number, attackerId: string, position: Vec3Tuple): void {
    const eventsBefore = this.events.length;
    const victimKind = this.state(victimId).rig?.spec.kind;
    const dealt = this.damage(victimId, amount, attackerId);
    if (dealt === null || victimKind === undefined) return;
    // Inserted ahead of anything the blow caused, so a hit is always reported before its kill.
    this.events.splice(eventsBefore, 0, {
      type: 'hit',
      attackerId,
      victimId,
      victimKind,
      damage: dealt,
      isBlocked: dealt === 0,
      position,
    });
  }

  /** Returns the health actually removed, or null when the victim has no vehicle to hurt. */
  private damage(victimId: string, amount: number, attackerId: string): number | null {
    const victim = this.state(victimId);
    const attacker = this.state(attackerId);
    if (!victim.rig) return null;

    const healthBefore = victim.health;
    victim.health = healthAfterDamage(healthBefore, amount);

    const dealt = healthBefore - victim.health;
    if (dealt === 0) return 0;
    victim.lastAttackerId = attackerId;
    victim.lastAttackedAt = this.elapsedSeconds;
    attacker.score += dealt;
    if (victim.health === 0) this.destroy(victim, attackerId);
    return dealt;
  }

  private scaleDamage(victimId: string, amount: number, attackerId: string): number {
    return (
      amount *
      damageDealtMultiplier(this.state(attackerId).effects) *
      damageTakenMultiplier(this.state(victimId).effects)
    );
  }

  private destroyFallenVehicles(): void {
    for (const driver of this.drivers()) {
      if (!this.hasFallen(driver.rig)) continue;
      this.destroy(driver, this.recentAttackerOf(driver));
    }
  }

  private hasFallen(rig: VehicleRig): boolean {
    const height = rig.height();
    if (height < KILL_PLANE_Y) return true;
    const position = rig.position();
    return (
      height < PIT_POINT_OF_NO_RETURN_Y && this.map.pits.some((pit) => rectContains(pit, position))
    );
  }

  private destroy(victim: ContestantState, killerId: string | null): void {
    const rig = victim.rig;
    if (!rig) return;

    // The killer may have left the match between landing the blow and the victim dying.
    const killer = killerId === null ? null : (this.contestantsById.get(killerId) ?? null);
    if (killer?.rig) killer.streak += 1;
    const payout = killer ? killPayout(rig.spec.killReward, killer.streak, victim.streak) : null;
    if (killer && payout) {
      killer.coins += payout.reward + payout.bounty;
      killer.score += payout.reward + payout.bounty;
    }

    this.events.push({
      type: 'destroyed',
      victimId: victim.id,
      victimKind: rig.spec.kind,
      killerId: killer?.id ?? null,
      killerStreak: killer?.streak ?? 0,
      payout,
      position: positionOf(rig),
    });
    rig.removeFromWorld(this.world);
    this.contestantIdByBody.delete(rig.body);
    victim.rig = null;
    victim.health = 0;
    victim.streak = 0;
    victim.isBoosting = false;
    victim.effects = new Map();
    victim.secondsWithoutVehicle = 0;
  }

  /**
   * Frees vehicles that cannot drive: on their roof, or beached with every wheel in the air. One
   * beached on the lip of a pit slides in instead, since lifting it would only drop it there again.
   */
  private rescueStuckVehicles(): void {
    for (const driver of this.drivers()) {
      const isOverturned = driver.rig.uprightness() < OVERTURNED_UPRIGHTNESS;
      const isBeached = driver.rig.groundedWheelCount() === 0 && driver.rig.speed() < BEACHED_SPEED;
      driver.secondsStuck =
        isOverturned || isBeached ? driver.secondsStuck + FIXED_TIMESTEP_SECONDS : 0;
      if (driver.secondsStuck < STUCK_SECONDS_BEFORE_RESCUE) continue;

      driver.secondsStuck = 0;
      const position = driver.rig.position();
      const isOnPitLip = this.map.pits.some((pit) => rectContains(pit, position, PIT_LIP_WIDTH));
      if (isBeached && isOnPitLip) this.destroy(driver, this.recentAttackerOf(driver));
      else driver.rig.turnUpright();
    }
  }

  private recentAttackerOf(victim: ContestantState): string | null {
    const wasHitRecently = this.elapsedSeconds - victim.lastAttackedAt < KILL_CREDIT_SECONDS;
    return wasHitRecently ? victim.lastAttackerId : null;
  }

  private collectPickups(): void {
    const elapsed = this.elapsedSeconds;
    for (const pickup of this.pickupStates) {
      pickup.isAvailable ||= elapsed >= pickup.availableAtSeconds;
      if (!pickup.isAvailable) continue;
      const collector = this.drivers().find((driver) => canReach(driver, pickup));
      if (collector) this.collect(pickup, collector);
    }
  }

  private collect(pickup: PickupState, collector: Driver): void {
    const maxHealth = collector.rig.spec.health;
    if (pickup.kind === 'heal' && collector.health >= maxHealth) return;

    pickup.isAvailable = false;
    pickup.availableAtSeconds =
      pickup.spot.opensWithSecondsRemaining === undefined
        ? this.elapsedSeconds + RESPAWN_SECONDS[pickup.kind]
        : Infinity;
    const powerUp = pickup.kind === 'crate' ? randomPowerUp(this.random) : null;
    this.events.push({
      type: 'pickup',
      contestantId: collector.id,
      kind: pickup.kind,
      powerUp,
      position: [pickup.spot.position.x, pickup.spot.groundY, pickup.spot.position.z],
    });

    if (pickup.kind === 'coin') collector.coins += COIN_VALUE;
    if (pickup.kind === 'heal') {
      collector.health = Math.min(maxHealth, collector.health + maxHealth * HEAL_FRACTION);
    }
    if (powerUp) this.applyPowerUp(collector, powerUp);
  }

  private applyPowerUp(collector: Driver, powerUp: PowerUpKind): void {
    if (isEffect(powerUp)) collector.effects.set(powerUp, EFFECT_SECONDS[powerUp]);
    if (powerUp === 'jackpot') collector.coins += JACKPOT_COINS;
    if (powerUp === 'shockwave') this.releaseShockwave(collector);
  }

  private releaseShockwave(source: Driver): void {
    const center = source.rig.body.position;
    this.events.push({
      type: 'shockwave',
      contestantId: source.id,
      position: positionOf(source.rig),
    });

    for (const driver of this.drivers()) {
      if (driver === source) continue;
      const offset = driver.rig.body.position.vsub(center);
      const strength = shockwaveStrength(offset.length());
      if (strength === 0) continue;

      offset.y = 0;
      offset.normalize();
      const push = offset.scale(SHOCKWAVE_PUSH_SPEED * strength);
      push.y = SHOCKWAVE_LIFT_SPEED * strength;
      driver.rig.shove(push);
      const damage = this.scaleDamage(driver.id, SHOCKWAVE_DAMAGE * strength, source.id);
      this.strike(driver.id, damage, source.id, positionOf(driver.rig));
    }
  }

  private advanceContestantClocks(): void {
    for (const contestant of this.contestantsById.values()) {
      if (!contestant.rig) contestant.secondsWithoutVehicle += FIXED_TIMESTEP_SECONDS;
      contestant.effects = effectsAfter(contestant.effects, FIXED_TIMESTEP_SECONDS);
    }
  }

  private finishRound(): void {
    this.hasEnded = true;
    const podium = podiumForScores(this.contestants);

    for (const place of podium) this.state(place.contestantId).coins += place.prize;
    this.events.push({ type: 'roundOver', podium });
  }
}

function createWorld(): CANNON.World {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -GRAVITY, 0) });
  world.defaultContactMaterial.friction = 0.05;
  world.defaultContactMaterial.restitution = 0.2;
  if (world.solver instanceof CANNON.GSSolver) world.solver.iterations = SOLVER_ITERATIONS;
  return world;
}

function createStaticBody(box: StaticBox): CANNON.Body {
  // Placed through the constructor: moving a static body afterwards leaves its bounding box stale.
  return new CANNON.Body({
    mass: 0,
    shape: new CANNON.Box(new CANNON.Vec3(...box.halfExtents)),
    position: new CANNON.Vec3(...box.center),
    quaternion: new CANNON.Quaternion(...box.quaternion),
  });
}

function createPickups(map: ArenaMap): PickupState[] {
  return pickupPlacements(map).map((placement, id) => {
    const remaining = placement.spot.opensWithSecondsRemaining;
    const availableAtSeconds = remaining === undefined ? 0 : ROUND_SECONDS - remaining;
    return { ...placement, id, availableAtSeconds, isAvailable: availableAtSeconds <= 0 };
  });
}

/** A pickup is collected by driving any part of the vehicle over it, or by a magnet nearby. */
function canReach(driver: Driver, pickup: Pickup): boolean {
  const { rig } = driver;
  const heightAboveSpot = Math.abs(rig.height() - pickup.spot.groundY);
  if (pickup.kind === 'coin' && driver.effects.has('magnet')) {
    return (
      planarDistance(rig.position(), pickup.spot.position) < MAGNET_REACH &&
      heightAboveSpot < MAGNET_REACH
    );
  }
  return rig.covers(pickup.spot.position, PICKUP_MARGIN) && heightAboveSpot < PICKUP_VERTICAL_REACH;
}

function positionOf(rig: VehicleRig): Vec3Tuple {
  return [rig.body.position.x, rig.body.position.y, rig.body.position.z];
}

function pairKey(attackerId: string, victimId: string): string {
  return `${attackerId}>${victimId}`;
}
