import * as CANNON from 'cannon-es';
import type { PlanarPoint } from '../shared/geometry';
import { clamp } from '../shared/geometry';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import type { DriveControls } from './driveControls';
import { DEFAULT_HANDLING, type HandlingPreset } from './handlingPreset';
import { NITRO_ACCELERATION_BOOST, NITRO_TOP_SPEED_BOOST } from './nitro';
import type { VehicleSpec } from './vehicleCatalog';

/** The chassis box sits this far above the body origin, which keeps the centre of mass low. */
export const CHASSIS_CENTER_HEIGHT = 0.25;
export const BUMPER_LENGTH = 0.6;

const SUSPENSION_REST_LENGTH = 0.35;
const WHEEL_MOUNT_ABOVE_CHASSIS_FLOOR = 0.15;
const WHEEL_INSET = 0.1;
const AXLE_POSITION_FRACTION = 0.32;
const WHEEL_COUNT = 4;
const FRONT_WHEELS = [0, 1] as const;

const REVERSE_SPEED_FRACTION = 0.4;
const REVERSE_ENGAGE_SPEED = 0.75;
const SLIDE_MIN_SPEED = 4;
const SPAWN_CLEARANCE = 1.2;

/** cannon-es drives a +z-forward raycast vehicle forward with a negative engine force. */
const ENGINE_FORWARD_SIGN = -1;
/** With +z forward and +y up, the right-hand side is -x, so steering right is a negative angle. */
const STEER_RIGHT_SIGN = -1;

const FORWARD_AXIS = new CANNON.Vec3(0, 0, 1);
const UP_AXIS = new CANNON.Vec3(0, 1, 0);

/** The physical body of one vehicle: a chassis with a front bumper on four raycast wheels. */
export class VehicleRig {
  readonly body: CANNON.Body;
  private readonly bumperShape: CANNON.Shape;
  private readonly raycastVehicle: CANNON.RaycastVehicle;

  constructor(
    readonly spec: VehicleSpec,
    chassisMaterial: CANNON.Material,
    private readonly tuning: HandlingPreset = DEFAULT_HANDLING,
  ) {
    const { body, bumper } = createChassisBody(spec, chassisMaterial);
    this.body = body;
    this.bumperShape = bumper;
    this.raycastVehicle = createRaycastVehicle(this.body, spec, tuning);
  }

  addToWorld(world: CANNON.World): void {
    this.raycastVehicle.addToWorld(world);
  }

  removeFromWorld(world: CANNON.World): void {
    this.raycastVehicle.removeFromWorld(world);
  }

  placeAt(position: PlanarPoint, groundY: number, heading: number): void {
    this.body.position.set(
      position.x,
      groundY + this.restingHeight() + SPAWN_CLEARANCE,
      position.z,
    );
    this.body.quaternion.setFromAxisAngle(UP_AXIS, heading);
    this.body.velocity.setZero();
    this.body.angularVelocity.setZero();
  }

  /** Applies one step of driver input. `isBoosting` is decided by whoever owns the nitro tank. */
  drive(controls: DriveControls, isBoosting: boolean): void {
    const speed = this.forwardSpeed();
    const isSliding =
      controls.handbrake === true &&
      speed > SLIDE_MIN_SPEED &&
      this.tuning.handbrakeDeceleration > 0;
    this.applyThrottle(clamp(controls.throttle, -1, 1), speed, isBoosting, isSliding);
    this.applySteering(clamp(controls.steer, -1, 1), speed);
  }

  /** Adds `velocity` to the vehicle, as from a blast. */
  shove(velocity: CANNON.Vec3): void {
    this.body.velocity.vadd(velocity, this.body.velocity);
  }

  position(): PlanarPoint {
    return { x: this.body.position.x, z: this.body.position.z };
  }

  height(): number {
    return this.body.position.y;
  }

  forwardSpeed(): number {
    return this.body.velocity.dot(this.forward());
  }

  heading(): number {
    const forward = this.forward();
    return Math.atan2(forward.x, forward.z);
  }

  forward(): CANNON.Vec3 {
    return this.body.quaternion.vmult(FORWARD_AXIS);
  }

  /**
   * Whether a point on the ground lies under the vehicle's body, bumper included, or within
   * `margin` metres of it.
   */
  covers(point: PlanarPoint, margin: number): boolean {
    const { width, length } = this.spec.handling;
    const local = this.body.pointToLocalFrame(
      new CANNON.Vec3(point.x, this.body.position.y, point.z),
    );
    return (
      Math.abs(local.x) < width / 2 + margin &&
      local.z > -length / 2 - margin &&
      local.z < length / 2 + BUMPER_LENGTH + margin
    );
  }

  groundedWheelCount(): number {
    return this.raycastVehicle.wheelInfos.filter((wheel) => wheel.isInContact).length;
  }

  speed(): number {
    return this.body.velocity.length();
  }

  /** Steering, front/rear travel, and grounded side slip used by client effects. */
  visualMotion(): readonly [number, number, number, number] {
    const [frontLeft, frontRight, rearLeft, rearRight] = this.raycastVehicle.wheelInfos;
    const travel = (left?: CANNON.WheelInfo, right?: CANNON.WheelInfo): number => {
      const average =
        ((left?.suspensionLength ?? SUSPENSION_REST_LENGTH) +
          (right?.suspensionLength ?? SUSPENSION_REST_LENGTH)) /
        2;
      return clamp(SUSPENSION_REST_LENGTH - average, -0.16, 0.19);
    };
    const localSpeed = this.body.vectorToLocalFrame(this.body.velocity);
    const slip =
      this.groundedWheelCount() >= 2
        ? clamp(Math.abs(localSpeed.x) / Math.max(7, Math.hypot(localSpeed.x, localSpeed.z)), 0, 1)
        : 0;
    return [
      frontLeft?.steering ?? 0,
      travel(frontLeft, frontRight),
      travel(rearLeft, rearRight),
      slip,
    ];
  }

  /** 1 when level, 0 on its side, -1 on its roof. */
  uprightness(): number {
    return this.body.quaternion.vmult(UP_AXIS).y;
  }

  /** Whether a contact, given as a world-frame offset from the body origin, is on the front bumper. */
  isBumperContact(contactOffset: CANNON.Vec3): boolean {
    const local = this.body.vectorToLocalFrame(contactOffset);
    return local.z > this.spec.handling.length / 2;
  }

  isBumperShape(shape: CANNON.Shape): boolean {
    return shape === this.bumperShape;
  }

  turnUpright(): void {
    this.placeAt(this.position(), this.height() - this.restingHeight(), this.heading());
  }

  private restingHeight(): number {
    const { height, wheelRadius } = this.spec.handling;
    return height / 2 - CHASSIS_CENTER_HEIGHT + wheelRadius + SUSPENSION_REST_LENGTH;
  }

  private applyThrottle(
    throttle: number,
    speed: number,
    isBoosting: boolean,
    isSliding: boolean,
  ): void {
    const { mass, acceleration } = this.spec.handling;
    const isReversing = throttle < 0;
    const isBraking =
      this.tuning.directionChangeDeceleration > 0 &&
      throttle * speed < 0 &&
      Math.abs(speed) > REVERSE_ENGAGE_SPEED;
    const isNitroLit = isBoosting && !isReversing && !isBraking && !isSliding;
    const topSpeed = this.spec.maxSpeed * (isNitroLit ? NITRO_TOP_SPEED_BOOST : 1);
    const speedLimit = isReversing ? this.spec.maxSpeed * REVERSE_SPEED_FRACTION : topSpeed;
    const speedInThrottleDirection = speed * (isReversing ? -1 : 1);
    const isUnderLimit = speedInThrottleDirection < speedLimit;

    const thrust = mass * acceleration * (isNitroLit ? NITRO_ACCELERATION_BOOST : 1);
    const force = isUnderLimit && !isBraking ? throttle * thrust : 0;
    const deceleration = isBraking
      ? this.tuning.directionChangeDeceleration * Math.abs(throttle)
      : throttle === 0
        ? this.tuning.coastDeceleration
        : 0;
    const impulsePerWheel = (mass * FIXED_TIMESTEP_SECONDS) / WHEEL_COUNT;

    for (const [index, wheel] of this.raycastVehicle.wheelInfos.entries()) {
      const isFront = index < FRONT_WHEELS.length;
      const isRearSliding = isSliding && !isFront;
      wheel.frictionSlip = isFront
        ? this.tuning.frontGrip
        : isRearSliding
          ? this.tuning.slideRearGrip
          : this.tuning.rearGrip;
      this.raycastVehicle.applyEngineForce(
        isRearSliding ? 0 : (ENGINE_FORWARD_SIGN * force) / WHEEL_COUNT,
        index,
      );
      const slideBrake = isRearSliding ? this.tuning.handbrakeDeceleration : 0;
      this.raycastVehicle.setBrake((deceleration + slideBrake) * impulsePerWheel, index);
    }
  }

  private applySteering(steer: number, speed: number): void {
    const { steeringAtRest, steeringAtSpeed } = this.tuning;
    const speedFraction = clamp(Math.abs(speed) / this.spec.maxSpeed, 0, 1);
    const maxAngle = steeringAtRest + (steeringAtSpeed - steeringAtRest) * speedFraction;
    for (const wheel of FRONT_WHEELS) {
      this.raycastVehicle.setSteeringValue(STEER_RIGHT_SIGN * steer * maxAngle, wheel);
    }
  }
}

function createChassisBody(
  spec: VehicleSpec,
  material: CANNON.Material,
): { body: CANNON.Body; bumper: CANNON.Shape } {
  const { width, height, length, mass } = spec.handling;
  const body = new CANNON.Body({ mass, material, linearDamping: 0.05, angularDamping: 0.5 });

  const chassis = new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, length / 2));
  body.addShape(chassis, new CANNON.Vec3(0, CHASSIS_CENTER_HEIGHT, 0));

  const bumper = new CANNON.Box(new CANNON.Vec3(width * 0.42, height * 0.2, BUMPER_LENGTH / 2));
  const bumperY = CHASSIS_CENTER_HEIGHT - height * 0.2;
  body.addShape(bumper, new CANNON.Vec3(0, bumperY, length / 2 + BUMPER_LENGTH / 2));

  return { body, bumper };
}

function createRaycastVehicle(
  body: CANNON.Body,
  spec: VehicleSpec,
  tuning: HandlingPreset,
): CANNON.RaycastVehicle {
  const { width, height, length, wheelRadius } = spec.handling;
  const vehicle = new CANNON.RaycastVehicle({
    chassisBody: body,
    indexRightAxis: 0,
    indexUpAxis: 1,
    indexForwardAxis: 2,
  });

  const mountX = width / 2 - WHEEL_INSET;
  const mountY = CHASSIS_CENTER_HEIGHT - height / 2 + WHEEL_MOUNT_ABOVE_CHASSIS_FLOOR;
  const mountZ = length * AXLE_POSITION_FRACTION;
  const mounts: readonly (readonly [number, number])[] = [
    [mountX, mountZ],
    [-mountX, mountZ],
    [mountX, -mountZ],
    [-mountX, -mountZ],
  ];

  for (const [x, z] of mounts) {
    vehicle.addWheel({
      radius: wheelRadius,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      chassisConnectionPointLocal: new CANNON.Vec3(x, mountY, z),
      suspensionRestLength: SUSPENSION_REST_LENGTH,
      suspensionStiffness: 40,
      dampingRelaxation: tuning.rebound,
      dampingCompression: tuning.compression,
      maxSuspensionForce: 1e6,
      maxSuspensionTravel: 0.3,
      frictionSlip: z > 0 ? tuning.frontGrip : tuning.rearGrip,
      rollInfluence: 0.01,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
    });
  }
  return vehicle;
}
