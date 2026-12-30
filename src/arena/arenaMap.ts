import type { PlanarPoint, Rect } from '../shared/geometry';
import { headingToward, rectContains, rectSpanning, squareAround } from '../shared/geometry';
import type { StaticBox } from './staticBoxes';
import { floorCellsAround, pillarBox, rampBox, slabBox } from './staticBoxes';

const ARENA_HALF_SIZE = 90;

/** Every map shares one footprint, so the fence and the camera never need to change. */
export const ARENA_BOUNDS: Rect = {
  minX: -ARENA_HALF_SIZE,
  maxX: ARENA_HALF_SIZE,
  minZ: -ARENA_HALF_SIZE,
  maxZ: ARENA_HALF_SIZE,
};

export const ARENA_CENTER: PlanarPoint = { x: 0, z: 0 };

/** Vehicles below this height have fallen out of the arena. */
export const KILL_PLANE_Y = -14;

/** A vehicle this far down inside a pit is past saving, even if it has wedged against the walls. */
export const PIT_POINT_OF_NO_RETURN_Y = -2;

export const FENCE_HEIGHT = 7;

/** A sunken road running along x, with a ramp at each end. Safe to drive in. */
export interface Trench {
  readonly rect: Rect;
  readonly depth: number;
  readonly rampLength: number;
}

/** A dirt slope from ground level at `from` up to `height` at `apex`, along x or along z. */
export interface Mound {
  readonly from: PlanarPoint;
  readonly apex: PlanarPoint;
  readonly height: number;
  readonly width: number;
}

/** Two pillars joined by a beam, along x or along z. */
export interface Overpass {
  readonly from: PlanarPoint;
  readonly to: PlanarPoint;
}

export interface PickupSpot {
  readonly position: PlanarPoint;
  /** Height of the surface the pickup floats above. */
  readonly groundY: number;
  /** Opens at this point on the round countdown and can be collected once that round. */
  readonly opensWithSecondsRemaining?: number;
}

export interface SpawnPoint {
  readonly position: PlanarPoint;
  readonly heading: number;
}

export interface ArenaTheme {
  readonly dirt: string;
  readonly dirtSpeckles: readonly string[];
}

export interface ArenaMap {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  /** Bottomless holes. Anything that falls in is destroyed. */
  readonly pits: readonly Rect[];
  readonly trenches: readonly Trench[];
  readonly mounds: readonly Mound[];
  readonly overpasses: readonly Overpass[];
  readonly coinSpots: readonly PickupSpot[];
  readonly healSpots: readonly PickupSpot[];
  readonly crateSpots: readonly PickupSpot[];
  readonly theme: ArenaTheme;
}

const FLOOR_THICKNESS = 8;
const MOUND_THICKNESS = 4;
const TRENCH_FLOOR_THICKNESS = 1;
const WALL_THICKNESS = 2;
const WALL_HEIGHT = 16;
const PILLAR_WIDTH = 2.4;
const PILLAR_HEIGHT = 9;
const BEAM_THICKNESS = 1.5;
const BEAM_WIDTH = 4;

const SPAWN_RING_POINTS = 14;
const SPAWN_RING_RADIUS = 76;
const SPAWN_CLEARANCE = 8;
const TRENCH_EXIT_RUNOFF = 8;

export function buildStaticBoxes(map: ArenaMap): StaticBox[] {
  const holes = [...map.pits, ...map.trenches.map((trench) => trench.rect)];
  return [
    ...floorCellsAround(ARENA_BOUNDS, holes).map((cell) =>
      slabBox(cell, 0, FLOOR_THICKNESS, 'dirt'),
    ),
    ...map.trenches.flatMap(trenchBoxes),
    ...map.mounds.map(moundBox),
    ...map.overpasses.flatMap(overpassBoxes),
    ...wallBoxes(),
  ];
}

function trenchBoxes(trench: Trench): StaticBox[] {
  const { rect, depth, rampLength } = trench;
  const midZ = (rect.minZ + rect.maxZ) / 2;
  const width = rect.maxZ - rect.minZ;
  const ramp = (bottomX: number, topX: number): StaticBox =>
    rampBox([bottomX, -depth, midZ], [topX, 0, midZ], width, TRENCH_FLOOR_THICKNESS, 'asphalt');

  return [
    slabBox(rect, -depth, TRENCH_FLOOR_THICKNESS, 'asphalt'),
    ramp(rect.minX + rampLength, rect.minX),
    ramp(rect.maxX - rampLength, rect.maxX),
  ];
}

function moundBox(mound: Mound): StaticBox {
  return rampBox(
    [mound.from.x, 0, mound.from.z],
    [mound.apex.x, mound.height, mound.apex.z],
    mound.width,
    MOUND_THICKNESS,
    'dirt',
  );
}

function overpassBoxes(overpass: Overpass): StaticBox[] {
  const { from, to } = overpass;
  const pillarSize = [PILLAR_WIDTH, PILLAR_HEIGHT, PILLAR_WIDTH] as const;
  const spanX = Math.abs(to.x - from.x) + BEAM_WIDTH;
  const spanZ = Math.abs(to.z - from.z) + BEAM_WIDTH;
  return [
    pillarBox(from.x, from.z, 0, pillarSize, 'concrete'),
    pillarBox(to.x, to.z, 0, pillarSize, 'concrete'),
    pillarBox(
      (from.x + to.x) / 2,
      (from.z + to.z) / 2,
      PILLAR_HEIGHT,
      [spanX, BEAM_THICKNESS, spanZ],
      'concrete',
    ),
  ];
}

function wallBoxes(): StaticBox[] {
  const span = ARENA_HALF_SIZE * 2 + WALL_THICKNESS * 2;
  const offset = ARENA_HALF_SIZE + WALL_THICKNESS / 2;
  const alongX = [span, WALL_HEIGHT, WALL_THICKNESS] as const;
  const alongZ = [WALL_THICKNESS, WALL_HEIGHT, span] as const;
  return [
    pillarBox(0, -offset, 0, alongX, 'boundary'),
    pillarBox(0, offset, 0, alongX, 'boundary'),
    pillarBox(-offset, 0, 0, alongZ, 'boundary'),
    pillarBox(offset, 0, 0, alongZ, 'boundary'),
  ];
}

/** Ground-level points just past the top of each ramp out of a trench. */
export function trenchExits(trench: Trench): PlanarPoint[] {
  const midZ = (trench.rect.minZ + trench.rect.maxZ) / 2;
  return [
    { x: trench.rect.minX - TRENCH_EXIT_RUNOFF, z: midZ },
    { x: trench.rect.maxX + TRENCH_EXIT_RUNOFF, z: midZ },
  ];
}

export function moundFootprint(mound: Mound): Rect {
  return rectSpanning(mound.from, mound.apex, mound.width / 2);
}

export function pillarFootprints(overpass: Overpass): Rect[] {
  return [overpass.from, overpass.to].map((pillar) => squareAround(pillar, PILLAR_WIDTH / 2));
}

/** Everything a vehicle should not be dropped onto or driven into blindly. */
export function obstructions(map: ArenaMap): Rect[] {
  return [
    ...map.pits,
    ...map.trenches.map((trench) => trench.rect),
    ...map.mounds.map(moundFootprint),
    ...map.overpasses.flatMap(pillarFootprints),
  ];
}

/** A ring of spawn points near the fence, each facing the middle and clear of obstructions. */
export function spawnPoints(map: ArenaMap): SpawnPoint[] {
  const blocked = obstructions(map);
  return Array.from({ length: SPAWN_RING_POINTS }, (_, index) => {
    const angle = (index / SPAWN_RING_POINTS) * Math.PI * 2;
    return { x: Math.cos(angle) * SPAWN_RING_RADIUS, z: Math.sin(angle) * SPAWN_RING_RADIUS };
  })
    .filter((position) => !blocked.some((rect) => rectContains(rect, position, SPAWN_CLEARANCE)))
    .map((position) => ({ position, heading: headingToward(position, ARENA_CENTER) }));
}

export type PickupKind = 'coin' | 'heal' | 'crate';

export interface PickupPlacement {
  readonly kind: PickupKind;
  readonly spot: PickupSpot;
}

/** Every pickup on the map, in a fixed order that both the simulation and its viewers rely on. */
export function pickupPlacements(map: ArenaMap): PickupPlacement[] {
  return [
    ...map.coinSpots.map((spot) => ({ kind: 'coin' as const, spot })),
    ...map.healSpots.map((spot) => ({ kind: 'heal' as const, spot })),
    ...map.crateSpots.map((spot) => ({ kind: 'crate' as const, spot })),
  ];
}
