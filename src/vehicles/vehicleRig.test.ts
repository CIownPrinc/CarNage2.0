import * as CANNON from 'cannon-es';
import { beforeEach, describe, expect, it } from 'vitest';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import type { DriveControls } from './driveControls';
import { NITRO_TOP_SPEED_BOOST } from './nitro';
import { vehicleSpec } from './vehicleCatalog';
import { VehicleRig } from './vehicleRig';

/** Learning tests: they pin down cannon-es sign conventions the rig depends on. */
describe('VehicleRig on flat ground', () => {
  let world: CANNON.World;
  let rig: VehicleRig;

  function simulate(seconds: number, controls: DriveControls): void {
    for (let elapsed = 0; elapsed < seconds; elapsed += FIXED_TIMESTEP_SECONDS) {
      rig.drive(controls, controls.boost);
      world.step(FIXED_TIMESTEP_SECONDS);
    }
  }

  beforeEach(() => {
    world = new CANNON.World({ gravity: new CANNON.Vec3(0, -20, 0) });
    const ground = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(500, 1, 500)),
    });
    ground.position.set(0, -1, 0);
    world.addBody(ground);

    rig = new VehicleRig(vehicleSpec('beetle'), new CANNON.Material('chassis'));
    rig.addToWorld(world);
    rig.placeAt({ x: 0, z: 0 }, 0, 0);
    simulate(1, { throttle: 0, steer: 0, boost: false });
  });

  it('settles on its wheels without sinking or flipping', () => {
    expect(rig.height()).toBeGreaterThan(0.3);
    expect(rig.height()).toBeLessThan(2);
    expect(rig.uprightness()).toBeGreaterThan(0.99);
  });

  it('knows when its wheels are on the ground and when they are not', () => {
    expect(rig.groundedWheelCount()).toBe(4);
    rig.placeAt({ x: 0, z: 0 }, 30, 0);
    simulate(0.2, { throttle: 0, steer: 0, boost: false });
    expect(rig.groundedWheelCount()).toBe(0);
  });

  it('drives toward +z, its forward direction, on positive throttle', () => {
    simulate(2, { throttle: 1, steer: 0, boost: false });
    expect(rig.position().z).toBeGreaterThan(5);
    expect(rig.forwardSpeed()).toBeGreaterThan(5);
  });

  it('reverses on negative throttle', () => {
    simulate(2, { throttle: -1, steer: 0, boost: false });
    expect(rig.position().z).toBeLessThan(-2);
  });

  it('turns toward -x, its right-hand side, on positive steer', () => {
    simulate(2, { throttle: 1, steer: 1, boost: false });
    expect(rig.position().x).toBeLessThan(-1);
  });

  it('does not exceed its top speed', () => {
    simulate(8, { throttle: 1, steer: 0, boost: false });
    expect(rig.forwardSpeed()).toBeLessThan(rig.spec.maxSpeed * 1.05);
    expect(rig.forwardSpeed()).toBeGreaterThan(rig.spec.maxSpeed * 0.85);
  });

  it('goes faster than its top speed on nitro, but not without limit', () => {
    simulate(8, { throttle: 1, steer: 0, boost: true });
    expect(rig.forwardSpeed()).toBeGreaterThan(rig.spec.maxSpeed * 1.2);
    expect(rig.forwardSpeed()).toBeLessThan(rig.spec.maxSpeed * NITRO_TOP_SPEED_BOOST * 1.05);
  });

  it('gets no nitro in reverse', () => {
    simulate(4, { throttle: -1, steer: 0, boost: true });
    expect(rig.forwardSpeed()).toBeGreaterThan(-rig.spec.maxSpeed * 0.5);
  });

  it('coasts to a near stop when the throttle is released', () => {
    simulate(2, { throttle: 1, steer: 0, boost: false });
    simulate(8, { throttle: 0, steer: 0, boost: false });
    expect(Math.abs(rig.forwardSpeed())).toBeLessThan(1);
  });

  it('reports a contact ahead of the chassis as a bumper contact', () => {
    const nose = rig.spec.handling.length / 2 + 0.3;
    expect(rig.isBumperContact(new CANNON.Vec3(0, 0, nose))).toBe(true);
    expect(rig.isBumperContact(new CANNON.Vec3(0.8, 0, 0))).toBe(false);
    expect(rig.isBumperContact(new CANNON.Vec3(0, 0, -nose))).toBe(false);
  });
});
