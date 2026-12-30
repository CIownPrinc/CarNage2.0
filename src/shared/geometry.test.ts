import { describe, expect, it } from 'vitest';
import { headingToward, mixQuat, mixVec3, pointAhead, rectContains, wrapAngle } from './geometry';

describe('wrapAngle', () => {
  it('leaves small angles alone', () => {
    expect(wrapAngle(0.5)).toBeCloseTo(0.5);
    expect(wrapAngle(-0.5)).toBeCloseTo(-0.5);
  });

  it('wraps past a half turn to the opposite sign', () => {
    expect(wrapAngle(Math.PI + 0.1)).toBeCloseTo(-Math.PI + 0.1);
    expect(wrapAngle(-Math.PI - 0.1)).toBeCloseTo(Math.PI - 0.1);
  });

  it('wraps whole turns to zero', () => {
    expect(wrapAngle(4 * Math.PI)).toBeCloseTo(0);
  });
});

describe('headingToward', () => {
  it('is zero when the target is straight ahead on +z', () => {
    expect(headingToward({ x: 0, z: 0 }, { x: 0, z: 5 })).toBeCloseTo(0);
  });

  it('is a quarter turn when the target is on +x', () => {
    expect(headingToward({ x: 0, z: 0 }, { x: 5, z: 0 })).toBeCloseTo(Math.PI / 2);
  });
});

describe('pointAhead', () => {
  it('moves along the heading', () => {
    const ahead = pointAhead({ x: 1, z: 1 }, Math.PI / 2, 4);
    expect(ahead.x).toBeCloseTo(5);
    expect(ahead.z).toBeCloseTo(1);
  });
});

describe('rectContains', () => {
  const rect = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };

  it('contains interior points and excludes exterior ones', () => {
    expect(rectContains(rect, { x: 5, z: 5 })).toBe(true);
    expect(rectContains(rect, { x: 11, z: 5 })).toBe(false);
  });

  it('grows by the margin', () => {
    expect(rectContains(rect, { x: 11, z: 5 }, 2)).toBe(true);
  });
});

describe('mixVec3', () => {
  it('blends each coordinate', () => {
    expect(mixVec3([0, 10, -4], [10, 20, 4], 0.25)).toEqual([2.5, 12.5, -2]);
  });
});

describe('mixQuat', () => {
  const identity = [0, 0, 0, 1] as const;
  const quarterTurn = [0, Math.SQRT1_2, 0, Math.SQRT1_2] as const;

  it('returns the endpoints at 0 and 1', () => {
    expect(mixQuat(identity, quarterTurn, 0)).toEqual([0, 0, 0, 1]);
    expect(mixQuat(identity, quarterTurn, 1)[1]).toBeCloseTo(Math.SQRT1_2);
  });

  it('stays a unit quaternion in between', () => {
    expect(Math.hypot(...mixQuat(identity, quarterTurn, 0.5))).toBeCloseTo(1);
  });

  it('takes the short way round when the quaternions have opposite signs', () => {
    const sameRotationNegated = [0, 0, 0, -1] as const;
    const halfway = mixQuat(identity, sameRotationNegated, 0.5);
    expect(Math.abs(halfway[3])).toBeCloseTo(1);
  });
});
