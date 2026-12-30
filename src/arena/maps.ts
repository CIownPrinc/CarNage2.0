import type { ArenaMap, PickupSpot } from './arenaMap';
import { PRACTICE_YARD } from './practiceYard';

function onGround(x: number, z: number): PickupSpot {
  return { position: { x, z }, groundY: 0 };
}

function raised(x: number, z: number, groundY: number): PickupSpot {
  return { position: { x, z }, groundY };
}

const SCRAPYARD_TRENCH_DEPTH = 4;
const MOUND_TOP = 3;
const LATE_CACHE_SECONDS_REMAINING = 30;

/** The original layout: a sunken road, three pits, and kickers that dare you to jump them. */
const SCRAPYARD: ArenaMap = {
  id: 'scrapyard',
  name: 'Scrapyard',
  tagline: 'Three pits and a sunken road',
  pits: [
    { minX: 34, maxX: 52, minZ: -48, maxZ: -30 },
    { minX: -72, maxX: -56, minZ: 48, maxZ: 64 },
    { minX: -12, maxX: 4, minZ: -74, maxZ: -60 },
  ],
  trenches: [
    {
      rect: { minX: -50, maxX: 14, minZ: 22, maxZ: 38 },
      depth: SCRAPYARD_TRENCH_DEPTH,
      rampLength: 16,
    },
  ],
  mounds: [
    { from: { x: -42, z: -30 }, apex: { x: -30, z: -30 }, height: MOUND_TOP, width: 12 },
    { from: { x: -18, z: -30 }, apex: { x: -30, z: -30 }, height: MOUND_TOP, width: 12 },
    { from: { x: 16, z: -39 }, apex: { x: 28, z: -39 }, height: 3.2, width: 12 },
    { from: { x: -38, z: 56 }, apex: { x: -50, z: 56 }, height: 3.2, width: 12 },
    { from: { x: 40, z: 36 }, apex: { x: 40, z: 48 }, height: MOUND_TOP, width: 12 },
    { from: { x: 40, z: 60 }, apex: { x: 40, z: 48 }, height: MOUND_TOP, width: 12 },
  ],
  overpasses: [
    { from: { x: -72, z: -62 }, to: { x: -44, z: -62 } },
    { from: { x: 64, z: 6 }, to: { x: 64, z: 30 } },
  ],
  coinSpots: [
    onGround(0, -12),
    onGround(22, 6),
    onGround(-24, 4),
    onGround(43, -62),
    onGround(-58, -62),
    onGround(64, 18),
    onGround(10, 62),
    onGround(-82, 56),
    onGround(-4, -48),
    raised(-10, 30, -SCRAPYARD_TRENCH_DEPTH),
    raised(-26, 30, -SCRAPYARD_TRENCH_DEPTH),
    raised(-30, -30, MOUND_TOP),
  ],
  healSpots: [onGround(0, 0), onGround(-64, -10), onGround(66, 62)],
  crateSpots: [
    onGround(60, -39),
    onGround(-80, 40),
    onGround(20, -80),
    raised(-18, 30, -SCRAPYARD_TRENCH_DEPTH),
    raised(40, 48, MOUND_TOP),
    { ...onGround(9, 8), opensWithSecondsRemaining: LATE_CACHE_SECONDS_REMAINING },
  ],
  theme: { dirt: '#9b6b3d', dirtSpeckles: ['#7d5230', '#b08050', '#6b4526'] },
};

const BRIDGE_HALF_WIDTH = 4;
const SINKHOLE_EDGE = 24;

/** One huge hole in the middle, crossed by a plus-shaped bridge with the best loot on it. */
const SINKHOLE: ArenaMap = {
  id: 'sinkhole',
  name: 'The Sinkhole',
  tagline: 'Cross the bridge if you dare',
  pits: [
    {
      minX: -SINKHOLE_EDGE,
      maxX: -BRIDGE_HALF_WIDTH,
      minZ: -SINKHOLE_EDGE,
      maxZ: -BRIDGE_HALF_WIDTH,
    },
    {
      minX: BRIDGE_HALF_WIDTH,
      maxX: SINKHOLE_EDGE,
      minZ: -SINKHOLE_EDGE,
      maxZ: -BRIDGE_HALF_WIDTH,
    },
    {
      minX: -SINKHOLE_EDGE,
      maxX: -BRIDGE_HALF_WIDTH,
      minZ: BRIDGE_HALF_WIDTH,
      maxZ: SINKHOLE_EDGE,
    },
    { minX: BRIDGE_HALF_WIDTH, maxX: SINKHOLE_EDGE, minZ: BRIDGE_HALF_WIDTH, maxZ: SINKHOLE_EDGE },
    { minX: 54, maxX: 70, minZ: 54, maxZ: 70 },
    { minX: -70, maxX: -54, minZ: -70, maxZ: -54 },
  ],
  trenches: [],
  mounds: [
    { from: { x: -48, z: -14 }, apex: { x: -36, z: -14 }, height: 3.2, width: 10 },
    { from: { x: 48, z: 14 }, apex: { x: 36, z: 14 }, height: 3.2, width: 10 },
    { from: { x: 14, z: -48 }, apex: { x: 14, z: -36 }, height: 3.2, width: 10 },
    { from: { x: -14, z: 48 }, apex: { x: -14, z: 36 }, height: 3.2, width: 10 },
  ],
  overpasses: [
    { from: { x: -62, z: 30 }, to: { x: -62, z: 58 } },
    { from: { x: 62, z: -58 }, to: { x: 62, z: -30 } },
  ],
  coinSpots: [
    onGround(0, -14),
    onGround(0, 14),
    onGround(-14, 0),
    onGround(14, 0),
    onGround(-40, 40),
    onGround(40, -40),
    onGround(0, -62),
    onGround(0, 62),
    onGround(-78, 0),
    onGround(78, 0),
    onGround(40, 40),
    onGround(-40, -40),
  ],
  healSpots: [onGround(0, 0), onGround(-74, 74), onGround(74, -74)],
  crateSpots: [
    onGround(0, -34),
    onGround(0, 34),
    onGround(-34, 0),
    onGround(34, 0),
    onGround(80, 80),
  ],
  theme: { dirt: '#7f7466', dirtSpeckles: ['#655c50', '#978b7b', '#4f483f'] },
};

const CRACK_HALF_WIDTH = 2.5;
const CRACK_OFFSET = 26;
const FAULT_TRENCH_DEPTH = 4;

function crackSegments(z: number): ArenaMap['pits'] {
  const spans = [
    [-74, -32],
    [-18, 18],
    [32, 74],
  ] as const;
  return spans.map(([minX, maxX]) => ({
    minX,
    maxX,
    minZ: z - CRACK_HALF_WIDTH,
    maxZ: z + CRACK_HALF_WIDTH,
  }));
}

/** Two long cracks split the arena into three strips, joined only by narrow land bridges. */
const FAULT_LINE: ArenaMap = {
  id: 'fault-line',
  name: 'Fault Line',
  tagline: 'Mind the cracks',
  pits: [...crackSegments(-CRACK_OFFSET), ...crackSegments(CRACK_OFFSET)],
  trenches: [
    {
      rect: { minX: -34, maxX: 34, minZ: -8, maxZ: 8 },
      depth: FAULT_TRENCH_DEPTH,
      rampLength: 16,
    },
  ],
  mounds: [
    { from: { x: -52, z: -48 }, apex: { x: -52, z: -36 }, height: 3, width: 12 },
    { from: { x: 52, z: 48 }, apex: { x: 52, z: 36 }, height: 3, width: 12 },
    { from: { x: 0, z: -50 }, apex: { x: 0, z: -38 }, height: 3, width: 12 },
    { from: { x: 0, z: 50 }, apex: { x: 0, z: 38 }, height: 3, width: 12 },
  ],
  overpasses: [
    { from: { x: -70, z: -66 }, to: { x: -42, z: -66 } },
    { from: { x: 42, z: 66 }, to: { x: 70, z: 66 } },
  ],
  coinSpots: [
    onGround(-25, -CRACK_OFFSET),
    onGround(25, -CRACK_OFFSET),
    onGround(-25, CRACK_OFFSET),
    onGround(25, CRACK_OFFSET),
    onGround(-60, 0),
    onGround(60, 0),
    onGround(-40, -60),
    onGround(40, -60),
    onGround(-40, 60),
    onGround(40, 60),
    raised(-8, 0, -FAULT_TRENCH_DEPTH),
    raised(8, 0, -FAULT_TRENCH_DEPTH),
  ],
  healSpots: [raised(0, 0, -FAULT_TRENCH_DEPTH), onGround(-80, -80), onGround(80, 80)],
  crateSpots: [
    onGround(0, -70),
    onGround(0, 70),
    onGround(-52, -14),
    onGround(52, 14),
    onGround(80, -80),
  ],
  theme: { dirt: '#a25a3c', dirtSpeckles: ['#82442c', '#bb7250', '#6c3723'] },
};

/** Played in this order, round after round. */
export const MAP_ROTATION: readonly ArenaMap[] = [SCRAPYARD, SINKHOLE, FAULT_LINE];

export const FIRST_MAP: ArenaMap = SCRAPYARD;

/** Looks a map up by the id sent over the network. */
export function mapById(id: string): ArenaMap | undefined {
  return id === PRACTICE_YARD.id ? PRACTICE_YARD : MAP_ROTATION.find((map) => map.id === id);
}

export function mapAfter(map: ArenaMap): ArenaMap {
  const next = MAP_ROTATION[(MAP_ROTATION.indexOf(map) + 1) % MAP_ROTATION.length];
  return next ?? FIRST_MAP;
}
