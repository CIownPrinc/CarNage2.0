import type { PlanarPoint, Rect } from '../shared/geometry';
import {
  clamp,
  headingToward,
  planarDistance,
  pointAhead,
  rectContains,
  wrapAngle,
} from '../shared/geometry';
import type { DriveControls } from '../vehicles/driveControls';

interface RivalPoint extends PlanarPoint {
  readonly velocity?: PlanarPoint;
}

/** Everything a bot knows about itself and the match on one step. */
export interface BotView {
  readonly position: PlanarPoint;
  readonly heading: number;
  readonly speed: number;
  readonly healthFraction: number;
  /** Nitro tank level, from 0 to 1. */
  readonly nitro: number;
  readonly rivals: readonly RivalPoint[];
  readonly healPickups: readonly PlanarPoint[];
  readonly cratePickups: readonly PlanarPoint[];
  readonly coinPickups: readonly PlanarPoint[];
}

export interface BotTrench {
  readonly rect: Rect;
  readonly exits: readonly PlanarPoint[];
}

export interface BotTerrain {
  readonly bounds: Rect;
  /** Pits and trenches: a bot will not drive into these on purpose. */
  readonly hazards: readonly Rect[];
  /** Solid things to steer around, such as pillars and the flanks of mounds. */
  readonly obstacles: readonly Rect[];
  /** Hazards that are survivable, with the points that lead out of them. */
  readonly trenches: readonly BotTrench[];
}

type Goal = 'rival' | 'pickup' | 'escape' | 'none';

interface Destination {
  readonly point: PlanarPoint;
  readonly goal: Goal;
}

const RETREAT_HEALTH_FRACTION = 0.35;
/** A crate this close is worth a detour from the hunt. */
const CRATE_DETOUR_DISTANCE = 32;
const BOUNDARY_MARGIN = 6;
const HAZARD_MARGIN = 4;
const OBSTACLE_MARGIN = 3;
const MIN_LOOKAHEAD = 8;
const LOOKAHEAD_SECONDS = 0.9;
/** Probes are spaced closely enough that a pillar cannot slip between two of them. */
const LOOKAHEAD_PROBES = [0.25, 0.5, 0.75, 1] as const;
const STEER_GAIN = 2.2;
const CAUTIOUS_THROTTLE = 0.45;
const SAFE_CORNER_SPEED = 14;
const MAX_INTERCEPT_SECONDS = 0.6;
const MIN_INTERCEPT_SPEED = 12;
const BOOST_MIN_NITRO = 0.35;
const BOOST_MAX_TURN = 0.2;
const BOOST_MIN_DISTANCE = 12;
const BOOST_MAX_DISTANCE = 60;
const BOOST_PATH_SAMPLE_METRES = 3;
/** Detours to try, in radians off the direct line, nearest first. */
const DETOUR_ANGLES = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3] as const;

export function decideControls(view: BotView, terrain: BotTerrain): DriveControls {
  const destination = chooseDestination(view, terrain);
  const direct = headingToward(view.position, destination.point);
  const clearHeading = DETOUR_ANGLES.map((detour) => direct + detour).find((heading) =>
    isPathClear(view, heading, terrain),
  );
  if (clearHeading === undefined) return { throttle: -1, steer: 0, boost: false };

  const turn = wrapAngle(clearHeading - view.heading);
  const isCurrentPathClear = isPathClear(view, view.heading, terrain);
  const cautiousThrottle = view.speed > SAFE_CORNER_SPEED ? 0 : CAUTIOUS_THROTTLE;
  return {
    throttle: isCurrentPathClear ? 1 : cautiousThrottle,
    // Heading grows toward +x, which is the vehicle's left, so a positive turn steers left.
    steer: clamp(-turn * STEER_GAIN, -1, 1),
    boost: isCurrentPathClear && shouldCharge(view, destination, turn, terrain),
  };
}

export function chooseDestination(view: BotView, terrain: BotTerrain): Destination {
  const trench = terrain.trenches.find((candidate) => rectContains(candidate.rect, view.position));
  const exit = trench && nearest(view.position, trench.exits);
  if (exit) return { point: exit, goal: 'escape' };

  const isRetreating = view.healthFraction < RETREAT_HEALTH_FRACTION;
  const heal = isRetreating ? nearest(view.position, view.healPickups) : undefined;
  if (heal) return { point: heal, goal: 'pickup' };

  const crate = nearest(view.position, view.cratePickups);
  if (crate && planarDistance(view.position, crate) < CRATE_DETOUR_DISTANCE) {
    return { point: crate, goal: 'pickup' };
  }

  const rival = nearest(view.position, view.rivals);
  if (rival) return { point: interceptPoint(view, rival, terrain), goal: 'rival' };

  const loot = crate ?? nearest(view.position, view.coinPickups);
  return loot ? { point: loot, goal: 'pickup' } : { point: view.position, goal: 'none' };
}

function interceptPoint(view: BotView, rival: RivalPoint, terrain: BotTerrain): PlanarPoint {
  const { x, z, velocity } = rival;
  if (!velocity) return { x, z };

  const arrival = planarDistance(view.position, rival) / Math.max(view.speed, MIN_INTERCEPT_SPEED);
  const leadTime = Math.min(arrival, MAX_INTERCEPT_SECONDS);
  const projected = { x: x + velocity.x * leadTime, z: z + velocity.z * leadTime };
  return isDrivable(projected, view.position, terrain) ? projected : { x, z };
}

/** Nitro is for the final run at a rival that is lined up, not for cruising. */
function shouldCharge(
  view: BotView,
  destination: Destination,
  turn: number,
  terrain: BotTerrain,
): boolean {
  const distance = planarDistance(view.position, destination.point);
  return (
    destination.goal === 'rival' &&
    view.nitro > BOOST_MIN_NITRO &&
    Math.abs(turn) < BOOST_MAX_TURN &&
    distance > BOOST_MIN_DISTANCE &&
    distance < BOOST_MAX_DISTANCE &&
    isChargePathClear(view, distance, terrain)
  );
}

function isChargePathClear(view: BotView, distance: number, terrain: BotTerrain): boolean {
  const samples = Math.ceil(distance / BOOST_PATH_SAMPLE_METRES);
  for (let sample = 1; sample <= samples; sample++) {
    const point = pointAhead(view.position, view.heading, (sample * distance) / samples);
    if (!isDrivable(point, view.position, terrain)) return false;
  }
  return true;
}

function nearest<Point extends PlanarPoint>(
  from: PlanarPoint,
  points: readonly Point[],
): Point | undefined {
  return points.reduce<Point | undefined>(
    (best, point) =>
      best && planarDistance(from, best) <= planarDistance(from, point) ? best : point,
    undefined,
  );
}

function isPathClear(view: BotView, heading: number, terrain: BotTerrain): boolean {
  const lookahead = Math.max(MIN_LOOKAHEAD, Math.abs(view.speed) * LOOKAHEAD_SECONDS);
  return LOOKAHEAD_PROBES.map((fraction) => fraction * lookahead).every((distance) =>
    isDrivable(pointAhead(view.position, heading, distance), view.position, terrain),
  );
}

function isDrivable(point: PlanarPoint, from: PlanarPoint, terrain: BotTerrain): boolean {
  // A bot already hugging the fence may still drive anywhere that takes it no closer.
  if (fenceIntrusion(point, terrain.bounds) > fenceIntrusion(from, terrain.bounds)) return false;
  // Likewise, something the bot is already inside cannot be avoided, only driven out of.
  const blocks = (area: Rect, margin: number): boolean =>
    rectContains(area, point, margin) && !rectContains(area, from);
  return !(
    terrain.hazards.some((hazard) => blocks(hazard, HAZARD_MARGIN)) ||
    terrain.obstacles.some((obstacle) => blocks(obstacle, OBSTACLE_MARGIN))
  );
}

/** How far a point reaches into the strip bots keep clear along the fence. Zero outside it. */
function fenceIntrusion(point: PlanarPoint, bounds: Rect): number {
  const distanceToFence = Math.min(
    point.x - bounds.minX,
    bounds.maxX - point.x,
    point.z - bounds.minZ,
    bounds.maxZ - point.z,
  );
  return Math.max(0, BOUNDARY_MARGIN - distanceToFence);
}
