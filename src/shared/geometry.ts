export interface PlanarPoint {
  readonly x: number;
  readonly z: number;
}

export interface Rect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export type Vec3Tuple = readonly [x: number, y: number, z: number];
export type QuatTuple = readonly [x: number, y: number, z: number, w: number];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function rectContains(rect: Rect, point: PlanarPoint, margin = 0): boolean {
  return (
    point.x > rect.minX - margin &&
    point.x < rect.maxX + margin &&
    point.z > rect.minZ - margin &&
    point.z < rect.maxZ + margin
  );
}

export function rectCenter(rect: Rect): PlanarPoint {
  return { x: (rect.minX + rect.maxX) / 2, z: (rect.minZ + rect.maxZ) / 2 };
}

export function planarDistance(a: PlanarPoint, b: PlanarPoint): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Wraps an angle in radians into (-PI, PI]. */
export function wrapAngle(angle: number): number {
  const wrapped = (angle + Math.PI) % (2 * Math.PI);
  return wrapped <= 0 ? wrapped + Math.PI : wrapped - Math.PI;
}

/** Heading is the yaw whose forward direction is (sin heading, 0, cos heading). */
export function headingToward(from: PlanarPoint, to: PlanarPoint): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

export function pointAhead(from: PlanarPoint, heading: number, distance: number): PlanarPoint {
  return { x: from.x + Math.sin(heading) * distance, z: from.z + Math.cos(heading) * distance };
}

export function squareAround(center: PlanarPoint, halfSize: number): Rect {
  return {
    minX: center.x - halfSize,
    maxX: center.x + halfSize,
    minZ: center.z - halfSize,
    maxZ: center.z + halfSize,
  };
}

/** The smallest rectangle containing both points, grown sideways by `halfWidth`. */
export function rectSpanning(a: PlanarPoint, b: PlanarPoint, halfWidth: number): Rect {
  const runsAlongX = Math.abs(a.x - b.x) > Math.abs(a.z - b.z);
  return {
    minX: Math.min(a.x, b.x) - (runsAlongX ? 0 : halfWidth),
    maxX: Math.max(a.x, b.x) + (runsAlongX ? 0 : halfWidth),
    minZ: Math.min(a.z, b.z) - (runsAlongX ? halfWidth : 0),
    maxZ: Math.max(a.z, b.z) + (runsAlongX ? halfWidth : 0),
  };
}

export function mixVec3(from: Vec3Tuple, to: Vec3Tuple, blend: number): Vec3Tuple {
  return [
    from[0] + (to[0] - from[0]) * blend,
    from[1] + (to[1] - from[1]) * blend,
    from[2] + (to[2] - from[2]) * blend,
  ];
}

/** Blends two rotations by the shortest way round. Accurate for the small steps between frames. */
export function mixQuat(from: QuatTuple, to: QuatTuple, blend: number): QuatTuple {
  const dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2] + from[3] * to[3];
  const sign = dot < 0 ? -1 : 1;
  const mixed = from.map((value, index) => value + ((to[index] ?? 0) * sign - value) * blend);
  const length = Math.hypot(...mixed) || 1;
  const [x = 0, y = 0, z = 0, w = 1] = mixed.map((value) => value / length);
  return [x, y, z, w];
}
