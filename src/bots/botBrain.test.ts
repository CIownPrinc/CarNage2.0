import { describe, expect, it } from 'vitest';
import type { Rect } from '../shared/geometry';
import type { BotTerrain, BotView } from './botBrain';
import { chooseDestination, decideControls } from './botBrain';

const pit: Rect = { minX: -5, maxX: 5, minZ: 20, maxZ: 30 };
const trench: Rect = { minX: 40, maxX: 60, minZ: -10, maxZ: 0 };
const pillar: Rect = { minX: -32, maxX: -28, minZ: -2, maxZ: 2 };
const terrain: BotTerrain = {
  bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
  hazards: [pit, trench],
  obstacles: [pillar],
  trenches: [
    {
      rect: trench,
      exits: [
        { x: 35, z: -5 },
        { x: 65, z: -5 },
      ],
    },
  ],
};

function viewOf(overrides: Partial<BotView>): BotView {
  return {
    position: { x: 0, z: 0 },
    heading: 0,
    speed: 10,
    healthFraction: 1,
    nitro: 1,
    rivals: [],
    healPickups: [],
    cratePickups: [],
    coinPickups: [],
    ...overrides,
  };
}

describe('chooseDestination', () => {
  it('hunts the nearest rival when healthy', () => {
    const rivals = [
      { x: 50, z: 50 },
      { x: -10, z: -10 },
    ];
    expect(chooseDestination(viewOf({ rivals }), terrain).point).toEqual({ x: -10, z: -10 });
  });

  it('leads a crossing rival by a limited amount', () => {
    const rival = { x: 0, z: -30, velocity: { x: 14, z: 0 } };
    const view = viewOf({ position: { x: 0, z: -58 }, rivals: [rival] });
    const { point } = chooseDestination(view, terrain);

    expect(point.x).toBeGreaterThan(0);
    expect(point.x).toBeLessThan(10);
    expect(point.z).toBe(rival.z);
    expect(decideControls(view, terrain).steer).toBeLessThan(0);
  });

  it('keeps the observed position when the projected intercept enters a pit', () => {
    const rival = { x: 8, z: 25, velocity: { x: -14, z: 0 } };
    const { point } = chooseDestination(viewOf({ rivals: [rival] }), terrain);

    expect(point).toEqual({ x: 8, z: 25 });
  });

  it('retreats to a heal pickup when badly damaged', () => {
    const view = viewOf({
      healthFraction: 0.2,
      rivals: [{ x: 5, z: 5 }],
      healPickups: [{ x: -40, z: 0 }],
    });
    expect(chooseDestination(view, terrain).point).toEqual({ x: -40, z: 0 });
  });

  it('keeps fighting when damaged but no heal is available', () => {
    const view = viewOf({ healthFraction: 0.2, rivals: [{ x: 5, z: 5 }] });
    expect(chooseDestination(view, terrain).point).toEqual({ x: 5, z: 5 });
  });

  it('detours for a crate that is close by', () => {
    const view = viewOf({ rivals: [{ x: 10, z: 10 }], cratePickups: [{ x: -15, z: 5 }] });
    expect(chooseDestination(view, terrain).point).toEqual({ x: -15, z: 5 });
  });

  it('ignores a distant crate while there is someone to hunt', () => {
    const view = viewOf({ rivals: [{ x: 10, z: 10 }], cratePickups: [{ x: -80, z: 80 }] });
    expect(chooseDestination(view, terrain).point).toEqual({ x: 10, z: 10 });
  });

  it('collects loot when nobody is around', () => {
    const view = viewOf({ coinPickups: [{ x: 8, z: -8 }] });
    expect(chooseDestination(view, terrain).point).toEqual({ x: 8, z: -8 });
  });

  it('heads for the nearest exit when down in a trench', () => {
    const view = viewOf({ position: { x: 58, z: -5 }, rivals: [{ x: 0, z: 0 }] });
    expect(chooseDestination(view, terrain).point).toEqual({ x: 65, z: -5 });
  });
});

describe('decideControls', () => {
  it('drives straight at a rival dead ahead', () => {
    const controls = decideControls(viewOf({ rivals: [{ x: 0, z: 10 }] }), terrain);
    expect(controls.throttle).toBe(1);
    expect(controls.steer).toBeCloseTo(0);
  });

  it('steers right for a rival on its right-hand side', () => {
    const controls = decideControls(viewOf({ rivals: [{ x: -15, z: 5 }] }), terrain);
    expect(controls.steer).toBeGreaterThan(0);
  });

  it('steers left for a rival on its left-hand side', () => {
    const controls = decideControls(viewOf({ rivals: [{ x: 15, z: 5 }] }), terrain);
    expect(controls.steer).toBeLessThan(0);
  });

  it('swerves and slows rather than driving into a pit between it and its rival', () => {
    const view = viewOf({ position: { x: 0, z: 8 }, rivals: [{ x: 0, z: 45 }] });
    const controls = decideControls(view, terrain);
    expect(controls.steer).not.toBeCloseTo(0);
    expect(controls.throttle).toBeLessThan(1);
  });

  it('releases the throttle if the current approach to a pit is fast', () => {
    const view = viewOf({
      position: { x: 0, z: 3 },
      speed: 24,
      rivals: [{ x: 0, z: 45 }],
    });
    const controls = decideControls(view, terrain);

    expect(controls.throttle).toBe(0);
    expect(controls.steer).not.toBeCloseTo(0);
    expect(controls.boost).toBe(false);
  });

  it('steers around a pillar between it and its rival', () => {
    const view = viewOf({ position: { x: -20, z: 0 }, heading: -Math.PI / 2 });
    const controls = decideControls({ ...view, rivals: [{ x: -45, z: 0 }] }, terrain);
    expect(controls.steer).not.toBeCloseTo(0);
  });

  it('drives away from the fence when pressed up against it', () => {
    const view = viewOf({ position: { x: 0, z: 97 }, heading: Math.PI, rivals: [{ x: 0, z: 0 }] });
    const controls = decideControls(view, terrain);
    expect(controls.throttle).toBeGreaterThan(0);
    expect(controls.steer).toBeCloseTo(0);
  });

  it('turns away from the arena boundary', () => {
    const view = viewOf({ position: { x: 0, z: 92 }, rivals: [{ x: 0, z: 99 }] });
    expect(decideControls(view, terrain).steer).not.toBeCloseTo(0);
  });

  describe('nitro', () => {
    const linedUp = viewOf({ position: { x: 20, z: -60 }, rivals: [{ x: 20, z: -30 }] });

    it('charges a rival that is lined up at range', () => {
      expect(decideControls(linedUp, terrain).boost).toBe(true);
    });

    it('holds back with a nearly empty tank', () => {
      expect(decideControls({ ...linedUp, nitro: 0.1 }, terrain).boost).toBe(false);
    });

    it('holds back while still turning onto the rival', () => {
      expect(decideControls({ ...linedUp, heading: 1.2 }, terrain).boost).toBe(false);
    });

    it('holds back when there is a hazard further down a clear-looking approach', () => {
      expect(decideControls(viewOf({ rivals: [{ x: 0, z: 45 }] }), terrain).boost).toBe(false);
    });

    it('is not wasted on pickups', () => {
      const view = viewOf({ position: { x: 20, z: -60 }, coinPickups: [{ x: 20, z: -30 }] });
      expect(decideControls(view, terrain).boost).toBe(false);
    });
  });
});
