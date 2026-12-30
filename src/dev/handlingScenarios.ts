import * as CANNON from 'cannon-es';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import type { DriveControls } from '../vehicles/driveControls';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import type { HandlingPreset } from '../vehicles/handlingPreset';
import { vehicleSpec } from '../vehicles/vehicleCatalog';
import { VehicleRig } from '../vehicles/vehicleRig';

const STRAIGHT: DriveControls = { throttle: 1, steer: 0, boost: false };
const REVERSE: DriveControls = { ...STRAIGHT, throttle: -1 };
const TURN: DriveControls = { ...STRAIGHT, steer: 0.8 };
const SLIDE: DriveControls = { ...TURN, handbrake: true };

/** Flat ground removes map, bot, and spawn variation from repeatable handling comparisons. */
export function measureHandling(preset: HandlingPreset) {
  const brake = createRun(preset);
  brake.advance(120, STRAIGHT);
  const speedBeforeBraking = brake.rig.forwardSpeed();
  const brakeStart = brake.rig.position().z;
  const brakeTicks = brake.advance(120, REVERSE, () => brake.rig.forwardSpeed() <= 0.75);

  const turn = createRun(preset);
  const slide = createRun(preset);
  for (const run of [turn, slide]) run.advance(75, STRAIGHT);
  turn.advance(42, TURN);
  slide.advance(42, SLIDE);
  const slideExitSpeed = slide.rig.speed();
  const slideExitSlip = slipRatio(slide.rig);
  const normalTurnHeading = Math.abs(turn.rig.heading());
  const slideHeading = Math.abs(slide.rig.heading());
  slide.advance(75, STRAIGHT);

  return {
    speedBeforeBraking,
    stoppingSeconds: brakeTicks * FIXED_TIMESTEP_SECONDS,
    stoppingDistance: brake.rig.position().z - brakeStart,
    normalTurnHeading,
    slideHeading,
    slideExitSpeed,
    slideExitSlip,
    recoverySlip: slipRatio(slide.rig),
    recoveryUprightness: slide.rig.uprightness(),
  };
}

function slipRatio(rig: VehicleRig): number {
  const velocity = rig.body.vectorToLocalFrame(rig.body.velocity);
  return Math.abs(velocity.x) / Math.max(1, Math.hypot(velocity.x, velocity.z));
}

function createRun(preset: HandlingPreset) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -20, 0) });
  const ground = new CANNON.Body({
    mass: 0,
    position: new CANNON.Vec3(0, -1, 0),
    shape: new CANNON.Box(new CANNON.Vec3(500, 1, 500)),
  });
  world.addBody(ground);
  const rig = new VehicleRig(vehicleSpec('beetle'), new CANNON.Material('chassis'), preset);
  rig.addToWorld(world);
  rig.placeAt({ x: 0, z: 0 }, 0, 0);

  function advance(ticks: number, controls: DriveControls, done = () => false): number {
    for (let tick = 1; tick <= ticks; tick += 1) {
      rig.drive(controls, controls.boost);
      world.step(FIXED_TIMESTEP_SECONDS);
      if (done()) return tick;
    }
    return ticks;
  }

  advance(60, IDLE_CONTROLS);
  return { rig, advance };
}
