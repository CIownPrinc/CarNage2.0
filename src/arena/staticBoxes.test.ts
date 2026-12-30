import { describe, expect, it } from 'vitest';
import type { Rect } from '../shared/geometry';
import { rectContains } from '../shared/geometry';
import { floorCellsAround, rampBox, slabBox } from './staticBoxes';

const bounds: Rect = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };

function area(rect: Rect): number {
  return (rect.maxX - rect.minX) * (rect.maxZ - rect.minZ);
}

function totalArea(rects: readonly Rect[]): number {
  return rects.reduce((sum, rect) => sum + area(rect), 0);
}

describe('floorCellsAround', () => {
  it('covers the whole bounds with one cell when there are no holes', () => {
    expect(floorCellsAround(bounds, [])).toEqual([bounds]);
  });

  it('leaves a hole uncovered and covers everything else', () => {
    const hole: Rect = { minX: -2, maxX: 4, minZ: 0, maxZ: 5 };
    const cells = floorCellsAround(bounds, [hole]);

    expect(totalArea(cells)).toBeCloseTo(area(bounds) - area(hole));
    expect(cells.some((cell) => rectContains(cell, { x: 1, z: 2 }))).toBe(false);
  });

  it('handles two separate holes', () => {
    const holes: Rect[] = [
      { minX: -8, maxX: -6, minZ: -8, maxZ: -6 },
      { minX: 3, maxX: 7, minZ: 2, maxZ: 9 },
    ];
    const cells = floorCellsAround(bounds, holes);

    expect(totalArea(cells)).toBeCloseTo(area(bounds) - totalArea(holes));
  });

  it('handles a hole touching the boundary', () => {
    const hole: Rect = { minX: 5, maxX: 10, minZ: -10, maxZ: 0 };
    const cells = floorCellsAround(bounds, [hole]);

    expect(totalArea(cells)).toBeCloseTo(area(bounds) - area(hole));
  });
});

describe('slabBox', () => {
  it('puts its top face at the requested height', () => {
    const slab = slabBox(bounds, -4, 2, 'asphalt');
    expect(slab.center[1] + slab.halfExtents[1]).toBeCloseTo(-4);
  });
});

describe('rampBox', () => {
  it('is as long as the slope it spans', () => {
    const ramp = rampBox([0, 0, 0], [0, 3, 4], 6, 1, 'dirt');
    expect(ramp.halfExtents[2] * 2).toBeCloseTo(5);
  });

  it('hangs its thickness below the slope, so its centre is under the midpoint', () => {
    const ramp = rampBox([0, 0, 0], [0, 3, 4], 6, 2, 'dirt');
    expect(ramp.center[1]).toBeLessThan(1.5);
    expect(Math.hypot(ramp.center[0], ramp.center[1] - 1.5, ramp.center[2] - 2)).toBeCloseTo(1);
  });

  it('needs no rotation for a level run along +z', () => {
    const ramp = rampBox([0, 0, 0], [0, 0, 10], 4, 1, 'dirt');
    expect(ramp.quaternion[3]).toBeCloseTo(1);
  });
});
