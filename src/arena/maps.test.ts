import { describe, expect, it } from 'vitest';
import { planarDistance, rectContains } from '../shared/geometry';
import type { ArenaMap, PickupSpot } from './arenaMap';
import {
  ARENA_BOUNDS,
  ARENA_CENTER,
  moundFootprint,
  obstructions,
  pickupPlacements,
  spawnPoints,
} from './arenaMap';
import { FIRST_MAP, MAP_ROTATION, mapAfter } from './maps';

const MIN_SPAWN_POINTS = 8;

function allSpots(map: ArenaMap): PickupSpot[] {
  return [...map.coinSpots, ...map.healSpots, ...map.crateSpots];
}

describe.each(MAP_ROTATION)('map "$name"', (map) => {
  it('has at least two death pits', () => {
    expect(map.pits.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps every feature inside the fence', () => {
    for (const rect of obstructions(map)) {
      expect(rect.minX).toBeGreaterThan(ARENA_BOUNDS.minX);
      expect(rect.maxX).toBeLessThan(ARENA_BOUNDS.maxX);
      expect(rect.minZ).toBeGreaterThan(ARENA_BOUNDS.minZ);
      expect(rect.maxZ).toBeLessThan(ARENA_BOUNDS.maxZ);
    }
  });

  it('never floats a pickup over a pit', () => {
    for (const spot of allSpots(map)) {
      expect(map.pits.some((pit) => rectContains(pit, spot.position))).toBe(false);
    }
  });

  it('puts trench pickups on the trench floor and nothing else below ground', () => {
    for (const spot of allSpots(map)) {
      const trench = map.trenches.find((candidate) => rectContains(candidate.rect, spot.position));
      if (trench) expect(spot.groundY).toBe(-trench.depth);
      else expect(spot.groundY).toBeGreaterThanOrEqual(0);
    }
  });

  it('only raises pickups that sit on a mound', () => {
    for (const spot of allSpots(map).filter((candidate) => candidate.groundY > 0)) {
      const isOnMound = map.mounds.some((mound) =>
        rectContains(moundFootprint(mound), spot.position, 0.5),
      );
      expect(isOnMound).toBe(true);
    }
  });

  it('offers plenty of spawn points, all clear of obstructions', () => {
    const points = spawnPoints(map);
    expect(points.length).toBeGreaterThanOrEqual(MIN_SPAWN_POINTS);
    for (const point of points) {
      expect(obstructions(map).some((rect) => rectContains(rect, point.position))).toBe(false);
    }
  });

  it('offers every kind of pickup', () => {
    expect(map.coinSpots.length).toBeGreaterThan(0);
    expect(map.healSpots.length).toBeGreaterThan(0);
    expect(map.crateSpots.length).toBeGreaterThan(0);
  });
});

describe('map rotation', () => {
  it('visits every map and wraps back to the first', () => {
    let map = FIRST_MAP;
    const visited = MAP_ROTATION.map(() => {
      const current = map;
      map = mapAfter(map);
      return current.id;
    });
    expect(new Set(visited).size).toBe(MAP_ROTATION.length);
    expect(map).toBe(FIRST_MAP);
  });
});

describe('late cache', () => {
  it('marks just one central, open crate in Scrapyard for the last thirty seconds', () => {
    const placements = MAP_ROTATION.flatMap((map) =>
      pickupPlacements(map)
        .filter(({ spot }) => spot.opensWithSecondsRemaining !== undefined)
        .map((placement) => ({ map, ...placement })),
    );
    expect(placements).toHaveLength(1);
    const cache = placements[0];
    if (!cache) throw new Error('Expected a timed cache');
    expect(cache.map.id).toBe(FIRST_MAP.id);
    expect(cache.kind).toBe('crate');
    expect(cache.spot.opensWithSecondsRemaining).toBe(30);
    expect(cache.spot.groundY).toBe(0);
    expect(planarDistance(cache.spot.position, ARENA_CENTER)).toBeLessThan(20);
    expect(obstructions(cache.map).some((area) => rectContains(area, cache.spot.position, 8))).toBe(
      false,
    );
  });
});
