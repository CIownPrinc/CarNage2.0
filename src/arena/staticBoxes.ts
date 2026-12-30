import type { QuatTuple, Rect, Vec3Tuple } from '../shared/geometry';

export type Surface = 'dirt' | 'asphalt' | 'concrete' | 'boundary';

/** One immovable box of arena geometry, consumed identically by physics and rendering. */
export interface StaticBox {
  readonly center: Vec3Tuple;
  readonly halfExtents: Vec3Tuple;
  readonly quaternion: QuatTuple;
  readonly surface: Surface;
}

const NO_ROTATION: QuatTuple = [0, 0, 0, 1];

/** A level box covering `rect` whose top face sits at `topY`. */
export function slabBox(rect: Rect, topY: number, thickness: number, surface: Surface): StaticBox {
  return {
    center: [(rect.minX + rect.maxX) / 2, topY - thickness / 2, (rect.minZ + rect.maxZ) / 2],
    halfExtents: [(rect.maxX - rect.minX) / 2, thickness / 2, (rect.maxZ - rect.minZ) / 2],
    quaternion: NO_ROTATION,
    surface,
  };
}

/** An upright box standing on `baseY`, centred on (x, z). */
export function pillarBox(
  x: number,
  z: number,
  baseY: number,
  size: Vec3Tuple,
  surface: Surface,
): StaticBox {
  return {
    center: [x, baseY + size[1] / 2, z],
    halfExtents: [size[0] / 2, size[1] / 2, size[2] / 2],
    quaternion: NO_ROTATION,
    surface,
  };
}

/**
 * A tilted box whose top face runs from the middle of its low edge at `low` to the middle of its
 * high edge at `high`. The thickness hangs below that face so the box can be sunk into the ground.
 */
export function rampBox(
  low: Vec3Tuple,
  high: Vec3Tuple,
  width: number,
  thickness: number,
  surface: Surface,
): StaticBox {
  const [dx, dy, dz] = [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
  const length = Math.hypot(dx, dy, dz);
  const yaw = Math.atan2(dx, dz);
  const pitch = -Math.asin(dy / length);

  const [sinYaw, cosYaw] = [Math.sin(yaw / 2), Math.cos(yaw / 2)];
  const [sinPitch, cosPitch] = [Math.sin(pitch / 2), Math.cos(pitch / 2)];
  const quaternion: QuatTuple = [
    cosYaw * sinPitch,
    sinYaw * cosPitch,
    -sinYaw * sinPitch,
    cosYaw * cosPitch,
  ];

  const surfaceNormal: Vec3Tuple = [
    Math.sin(pitch) * Math.sin(yaw),
    Math.cos(pitch),
    Math.sin(pitch) * Math.cos(yaw),
  ];
  const halfThickness = thickness / 2;

  return {
    center: [
      (low[0] + high[0]) / 2 - surfaceNormal[0] * halfThickness,
      (low[1] + high[1]) / 2 - surfaceNormal[1] * halfThickness,
      (low[2] + high[2]) / 2 - surfaceNormal[2] * halfThickness,
    ],
    halfExtents: [width / 2, halfThickness, length / 2],
    quaternion,
    surface,
  };
}

/** Tiles `bounds` with rectangles that leave every hole uncovered. */
export function floorCellsAround(bounds: Rect, holes: readonly Rect[]): Rect[] {
  const xCuts = sortedCuts(
    bounds.minX,
    bounds.maxX,
    holes.flatMap((hole) => [hole.minX, hole.maxX]),
  );
  const zCuts = sortedCuts(
    bounds.minZ,
    bounds.maxZ,
    holes.flatMap((hole) => [hole.minZ, hole.maxZ]),
  );

  const cells: Rect[] = [];
  forEachSpan(zCuts, (minZ, maxZ) => {
    let openCell: Rect | undefined;
    forEachSpan(xCuts, (minX, maxX) => {
      const cell: Rect = { minX, maxX, minZ, maxZ };
      if (holes.some((hole) => isInside(cell, hole))) {
        openCell = undefined;
        return;
      }
      if (openCell) cells.pop();
      openCell = openCell ? { ...openCell, maxX } : cell;
      cells.push(openCell);
    });
  });
  return cells;
}

function sortedCuts(min: number, max: number, candidates: readonly number[]): number[] {
  const inside = candidates.filter((cut) => cut > min && cut < max);
  return [...new Set([min, ...inside, max])].sort((a, b) => a - b);
}

function forEachSpan(cuts: readonly number[], visit: (start: number, end: number) => void): void {
  cuts.slice(1).forEach((end, index) => {
    visit(cuts[index] ?? end, end);
  });
}

function isInside(cell: Rect, hole: Rect): boolean {
  return (
    cell.minX >= hole.minX &&
    cell.maxX <= hole.maxX &&
    cell.minZ >= hole.minZ &&
    cell.maxZ <= hole.maxZ
  );
}
