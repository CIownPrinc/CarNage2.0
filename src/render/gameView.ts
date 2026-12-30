import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { ArenaMap } from '../arena/arenaMap';
import { ARENA_BOUNDS } from '../arena/arenaMap';
import type { StaticBox } from '../arena/staticBoxes';
import type { EffectKind } from '../combat/powerUps';
import type { QuatTuple, Vec3Tuple } from '../shared/geometry';
import { clamp } from '../shared/geometry';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import { VEHICLE_KINDS, vehicleSpec } from '../vehicles/vehicleCatalog';
import { ArenaScene } from './arenaScene';
import { CameraOcclusion } from './cameraOcclusion';
import { daylightAt, STARTING_TIME_OF_DAY, timeOfDayAfter } from './dayCycle';
import { Effects } from './effects';
import { Sky } from './sky';
import { VehicleModel } from './vehicleModel';
import type { VehicleAssets } from './vehicleAssets';

/** What the view needs to know about one live vehicle this frame. */
export interface VehicleSnapshot {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly position: Vec3Tuple;
  readonly quaternion: QuatTuple;
  readonly forwardSpeed: number;
  readonly steering: number;
  readonly frontTravel: number;
  readonly rearTravel: number;
  readonly slip: number;
  readonly healthFraction: number;
  readonly isBoosting: boolean;
  /** The power-up to show around the vehicle, if any. */
  readonly aura: EffectKind | null;
}

export type PickupLook = 'coin' | 'heal' | 'crate';

export interface PickupSnapshot {
  readonly id: number;
  readonly kind: PickupLook;
  readonly position: Vec3Tuple;
  readonly isAvailable: boolean;
  readonly isLocked: boolean;
}

export interface ViewFrame {
  readonly vehicles: readonly VehicleSnapshot[];
  readonly pickups: readonly PickupSnapshot[];
  /** The vehicle the camera chases, or null while the player has none. */
  readonly focusId: string | null;
  /** False while the player is at full health, when repair pickups cannot be collected. */
  readonly canFocusHeal: boolean;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
  readonly isInFront: boolean;
  readonly distance: number;
}

const AURA_COLORS: Readonly<Record<EffectKind, number>> = {
  shield: 0x4fd8ff,
  fury: 0xff3b2f,
  overdrive: 0xffa23a,
  magnet: 0xc56bff,
};

export const PICKUP_COLORS: Readonly<Record<PickupLook, readonly number[]>> = {
  coin: [0xf6b21b, 0xffe08a],
  heal: [0x53d769, 0xc9ffd2],
  crate: [0xa45bff, 0xe3c7ff],
};

const BASE_FOV = 60;
const TOP_SPEED_FOV_BOOST = 8;
const NITRO_FOV_BOOST = 5;
const FOV_STIFFNESS = 5;
const CAMERA_STIFFNESS = 6;
const CAMERA_LOOK_AHEAD = 5;
const CAMERA_PIVOT_HEIGHT = 1.4;
const CAMERA_HEADING_STIFFNESS = 9;
const CAMERA_LOOK_STIFFNESS = 12;
/** The camera never leaves the arena, so it cannot end up looking in through the fence. */
const CAMERA_FENCE_GAP = 1.5;
const CAMERA_MIN_HEIGHT = 1.4;
const MAX_SHAKE_METRES = 0.44;
const SHAKE_RECOVERY_PER_SECOND = 1.8;
/** An explosion this far away no longer shakes the camera. */
const SHAKE_RANGE = 70;
const IDLE_ORBIT_RADIUS = 96;
const IDLE_ORBIT_HEIGHT = 34;
const IDLE_ORBIT_SPEED = 0.07;
const SHADOW_RANGE = 70;
const SUN_DISTANCE = 150;
const HEADLAMP_CANDELA = 900;
const PICKUP_HOVER_HEIGHT = 1.3;
const UNUSABLE_PICKUP_OPACITY = 0.3;
const PICKUP_SPIN_SPEED = 2.4;
const SHOCKWAVE_COLOR = 0x9be2ff;

/** Draws the match. Owns the Three.js scene and nothing about the rules. */
export class GameView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.5, 900);
  private readonly sun = new THREE.DirectionalLight(0xfff0d2, 1.9);
  private readonly ambient = new THREE.HemisphereLight(0xe4f1ff, 0x8a6a45, 1.1);
  private readonly headlamp = new THREE.SpotLight(0xfff3c4, 0, 70, 0.55, 0.6, 1.4);
  private readonly fog = new THREE.Fog(0xc3cbb6, 140, 520);
  private readonly sky = new Sky();
  private readonly effects = new Effects();
  private readonly models = new Map<
    string,
    { kind: VehicleKind; model: VehicleModel; asset: THREE.Group | undefined }
  >();
  private readonly pickupMeshes = new Map<number, THREE.Object3D>();
  private readonly healMaterial = new THREE.MeshStandardMaterial({
    color: 0x53d769,
    emissive: 0x145c22,
    roughness: 0.5,
    transparent: true,
  });
  private readonly lookTarget = new THREE.Vector3();
  private readonly seat = new THREE.Vector3(0, IDLE_ORBIT_HEIGHT, IDLE_ORBIT_RADIUS);
  private readonly heading = new THREE.Vector3(0, 0, 1);
  private readonly focusPosition = new THREE.Vector3();
  private readonly wantedSeat = new THREE.Vector3();
  private readonly wantedLook = new THREE.Vector3();
  private readonly cameraAnchor = new THREE.Vector3();
  private cameraOcclusion = new CameraOcclusion([]);
  private arena: ArenaScene | null = null;
  private arenaId: string | null = null;
  private timeOfDay = STARTING_TIME_OF_DAY;
  private elapsedSeconds = 0;
  private trauma = 0;
  private nextModelSeed = 1;
  private hasFocusedBefore = false;
  private wasFocused = false;
  private readonly reducedMotion: MediaQueryList;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly assets: VehicleAssets,
    lowGraphics = false,
  ) {
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowGraphics });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowGraphics ? 1 : 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene.fog = this.fog;
    const generator = new THREE.PMREMGenerator(this.renderer);
    const studio = new RoomEnvironment();
    this.scene.environment = generator.fromScene(studio, 0.08).texture;
    this.scene.environmentIntensity = 0.44;
    studio.dispose();
    generator.dispose();
    this.scene.add(this.sky.root, this.effects.root, this.ambient, this.headlamp);
    this.scene.add(this.headlamp.target);
    this.addSun(lowGraphics ? 1024 : 2048);
    this.resize();
  }

  /** 0 in daylight, 1 at night. */
  get darkness(): number {
    return daylightAt(this.timeOfDay).darkness;
  }

  /** Swaps in a new map and forgets everything drawn on the old one. */
  loadArena(map: ArenaMap, boxes: readonly StaticBox[]): void {
    if (this.arenaId !== map.id) {
      if (this.arena) {
        this.scene.remove(this.arena.root);
        this.arena.dispose();
      }
      this.arena = new ArenaScene(map, boxes);
      this.arenaId = map.id;
      this.cameraOcclusion = new CameraOcclusion(boxes);
      this.scene.add(this.arena.root);
    }

    for (const { model } of this.models.values()) {
      this.scene.remove(model.root);
      model.dispose();
    }
    this.models.clear();
    for (const mesh of this.pickupMeshes.values()) {
      this.scene.remove(mesh);
      mesh.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        (object.geometry as THREE.BufferGeometry).dispose();
        const materials = object.material as THREE.Material | THREE.Material[];
        for (const material of Array.isArray(materials) ? materials : [materials]) {
          if (material !== this.healMaterial) material.dispose();
        }
      });
    }
    this.pickupMeshes.clear();
    this.effects.clear();
    this.hasFocusedBefore = false;
    this.wasFocused = false;
  }

  resize(): void {
    const { clientWidth, clientHeight } = this.canvas;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / Math.max(clientHeight, 1);
    this.camera.updateProjectionMatrix();
  }

  render(frame: ViewFrame, deltaSeconds: number): void {
    this.elapsedSeconds += deltaSeconds;
    this.timeOfDay = timeOfDayAfter(this.timeOfDay, deltaSeconds);

    this.syncVehicles(frame.vehicles, deltaSeconds);
    this.syncPickups(frame.pickups);
    // Repair pickups fade to a ghost while the player has no damage for them to mend.
    this.healMaterial.opacity = frame.canFocusHeal ? 1 : UNUSABLE_PICKUP_OPACITY;
    this.effects.update(deltaSeconds);
    this.moveCamera(frame, deltaSeconds);
    this.applyDaylight(frame);
    this.renderer.render(this.scene, this.camera);
  }

  explode(position: Vec3Tuple, kind: VehicleKind): void {
    this.effects.explode(position, kind);
    this.shake(position, 0.9);
  }

  impact(position: Vec3Tuple, damage: number, victimKind: VehicleKind, isBlocked: boolean): void {
    this.effects.impact(position, damage, victimKind, isBlocked);
  }

  shockwave(position: Vec3Tuple, radius: number): void {
    this.effects.shockwave(position, SHOCKWAVE_COLOR, radius);
    this.shake(position, 0.6);
  }

  sparkle(position: Vec3Tuple, look: PickupLook): void {
    this.effects.sparkle(position, PICKUP_COLORS[look]);
  }

  /** Rattles the camera. `strength` runs from 0 to 1 and fades with distance from `position`. */
  shake(position: Vec3Tuple, strength: number): void {
    const distance = this.camera.position.distanceTo(new THREE.Vector3(...position));
    const falloff = clamp(1 - distance / SHAKE_RANGE, 0, 1);
    this.trauma = Math.min(1, this.trauma + strength * falloff);
  }

  /** Where a world position lands on the canvas, in CSS pixels. */
  toScreen(position: Vec3Tuple): ScreenPoint {
    const world = new THREE.Vector3(...position);
    const projected = world.clone().project(this.camera);
    return {
      x: ((projected.x + 1) / 2) * this.canvas.clientWidth,
      y: ((1 - projected.y) / 2) * this.canvas.clientHeight,
      isInFront: projected.z < 1,
      distance: world.distanceTo(this.camera.position),
    };
  }

  private addSun(shadowResolution: number): void {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowResolution, shadowResolution);
    const shadowCamera = this.sun.shadow.camera;
    shadowCamera.left = -SHADOW_RANGE;
    shadowCamera.right = SHADOW_RANGE;
    shadowCamera.top = SHADOW_RANGE;
    shadowCamera.bottom = -SHADOW_RANGE;
    shadowCamera.far = 320;
    this.scene.add(this.sun, this.sun.target);
  }

  private syncVehicles(vehicles: readonly VehicleSnapshot[], deltaSeconds: number): void {
    const liveIds = new Set(vehicles.map((vehicle) => vehicle.id));
    for (const [id, entry] of this.models) {
      if (liveIds.has(id)) continue;
      this.scene.remove(entry.model.root);
      entry.model.dispose();
      this.models.delete(id);
    }

    for (const vehicle of vehicles) {
      const model = this.modelFor(vehicle);
      model.root.position.set(...vehicle.position);
      model.root.quaternion.set(...vehicle.quaternion);
      model.animateWheels(
        vehicle.forwardSpeed * deltaSeconds,
        vehicle.steering,
        vehicle.frontTravel,
        vehicle.rearTravel,
      );
      model.showHealth(vehicle.healthFraction);
      model.showNitro(vehicle.isBoosting, this.elapsedSeconds);
      model.showAura(vehicle.aura ? AURA_COLORS[vehicle.aura] : null, this.elapsedSeconds);
      this.emitVehicleEffects(vehicle, model, deltaSeconds);
    }
  }

  private emitVehicleEffects(
    vehicle: VehicleSnapshot,
    model: VehicleModel,
    deltaSeconds: number,
  ): void {
    if (vehicle.slip > 0.2 && Math.abs(vehicle.forwardSpeed) > 4) {
      this.effects.tyreDust(
        model.root.localToWorld(model.tyreDustPosition),
        vehicle.slip,
        deltaSeconds,
      );
    }
    this.effects.smoulder(
      model.root.localToWorld(model.hoodPosition),
      vehicle.healthFraction,
      deltaSeconds,
    );
    if (!vehicle.isBoosting) return;
    const backward = new THREE.Vector3(0, 0, -1).applyQuaternion(model.root.quaternion);
    this.effects.nitroTrail(model.root.localToWorld(model.exhaustPosition), backward, deltaSeconds);
  }

  private modelFor(vehicle: VehicleSnapshot): VehicleModel {
    const asset = this.assets.get(vehicle.kind);
    const existing = this.models.get(vehicle.id);
    if (existing?.kind === vehicle.kind && existing.asset === asset) return existing.model;
    if (existing) {
      this.scene.remove(existing.model.root);
      existing.model.dispose();
    }

    const model = new VehicleModel(vehicleSpec(vehicle.kind), this.nextModelSeed++, asset);
    this.models.set(vehicle.id, { kind: vehicle.kind, model, asset });
    this.scene.add(model.root);
    return model;
  }

  private syncPickups(pickups: readonly PickupSnapshot[]): void {
    for (const pickup of pickups) {
      const mesh = this.pickupMeshes.get(pickup.id) ?? this.addPickupMesh(pickup);
      mesh.visible = pickup.isAvailable || pickup.isLocked;
      mesh.rotation.y = pickup.isLocked ? 0 : this.elapsedSeconds * PICKUP_SPIN_SPEED + pickup.id;
      mesh.scale.setScalar(pickup.isLocked ? 0.68 : 1);
      mesh.position.y =
        pickup.position[1] +
        PICKUP_HOVER_HEIGHT +
        (pickup.isLocked ? -0.35 : Math.sin(this.elapsedSeconds * 2 + pickup.id) * 0.15);
    }
  }

  private addPickupMesh(pickup: PickupSnapshot): THREE.Object3D {
    const mesh = PICKUP_BUILDERS[pickup.kind](this.healMaterial);
    mesh.position.set(pickup.position[0], pickup.position[1], pickup.position[2]);
    this.pickupMeshes.set(pickup.id, mesh);
    this.scene.add(mesh);
    return mesh;
  }

  private moveCamera(frame: ViewFrame, deltaSeconds: number): void {
    const focus = frame.vehicles.find((vehicle) => vehicle.id === frame.focusId);
    if (focus) {
      this.chase(focus, deltaSeconds);
      this.hasFocusedBefore = true;
    } else if (!this.hasFocusedBefore) {
      this.orbitArena();
    }
    // With no vehicle after a death, the camera simply stays on the wreck site.

    this.trauma = Math.max(0, this.trauma - SHAKE_RECOVERY_PER_SECOND * deltaSeconds);
    this.wasFocused = focus !== undefined;
    this.camera.position.copy(this.seat);
    if (!this.reducedMotion.matches) {
      const shake = this.trauma ** 2 * MAX_SHAKE_METRES;
      this.camera.position.x += Math.sin(this.elapsedSeconds * 59) * shake;
      this.camera.position.y += Math.sin(this.elapsedSeconds * 47) * shake * 0.6;
    }
    this.camera.lookAt(this.lookTarget);
  }

  private chase(focus: VehicleSnapshot, deltaSeconds: number): void {
    const spec = vehicleSpec(focus.kind);
    const position = this.focusPosition.set(...focus.position);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(
      new THREE.Quaternion(...focus.quaternion),
    );
    forward.y = 0;
    if (forward.lengthSq() > 0.04) {
      const snap = !this.wasFocused || this.heading.dot(forward) < -0.9;
      this.heading.lerp(
        forward.normalize(),
        snap ? 1 : damping(CAMERA_HEADING_STIFFNESS, deltaSeconds),
      );
      this.heading.normalize();
    }

    const speedFraction = clamp(Math.abs(focus.forwardSpeed) / spec.maxSpeed, 0, 1);
    const trail = 4.7 + spec.handling.length * 1.1 + speedFraction * 1.7;
    const lift = 2.5 + spec.handling.height * 1.2 + speedFraction * 0.35;
    const wanted = this.wantedSeat.copy(position).addScaledVector(this.heading, -trail);
    wanted.y += lift;
    keepInsideArena(wanted, position.y);

    this.seat.lerp(wanted, this.wasFocused ? damping(CAMERA_STIFFNESS, deltaSeconds) : 1);
    this.cameraAnchor.copy(position).y += CAMERA_PIVOT_HEIGHT;
    this.cameraOcclusion.clip(this.cameraAnchor, this.seat);
    const lead = focus.forwardSpeed < -1.5 ? 0 : CAMERA_LOOK_AHEAD * (0.55 + speedFraction * 0.45);
    this.wantedLook.copy(this.cameraAnchor).addScaledVector(this.heading, lead);
    this.lookTarget.lerp(
      this.wantedLook,
      this.wasFocused ? damping(CAMERA_LOOK_STIFFNESS, deltaSeconds) : 1,
    );

    const dynamicFov =
      TOP_SPEED_FOV_BOOST * speedFraction + (focus.isBoosting ? NITRO_FOV_BOOST : 0);
    const wantedFov = BASE_FOV + (this.reducedMotion.matches ? 0 : dynamicFov);
    if (Math.abs(wantedFov - this.camera.fov) > 0.02) {
      this.camera.fov += (wantedFov - this.camera.fov) * damping(FOV_STIFFNESS, deltaSeconds);
      this.camera.updateProjectionMatrix();
    }
  }

  private orbitArena(): void {
    const angle = this.elapsedSeconds * IDLE_ORBIT_SPEED;
    this.seat.set(
      Math.cos(angle) * IDLE_ORBIT_RADIUS,
      IDLE_ORBIT_HEIGHT,
      Math.sin(angle) * IDLE_ORBIT_RADIUS,
    );
    this.lookTarget.set(0, 0, 0);
  }

  private applyDaylight(frame: ViewFrame): void {
    const daylight = daylightAt(this.timeOfDay);
    this.sun.color.setHex(daylight.sunColor);
    this.sun.intensity = daylight.sunIntensity;
    this.sun.target.position.copy(this.lookTarget);
    this.sun.position
      .set(...daylight.towardSun)
      .multiplyScalar(SUN_DISTANCE)
      .add(this.lookTarget);
    this.ambient.intensity = daylight.ambientIntensity;
    this.fog.color.setHex(daylight.fog);
    this.sky.show(daylight, this.camera.position);
    this.arena?.animate(daylight.darkness, this.elapsedSeconds);

    for (const entry of this.models.values()) entry.model.showHeadlights(daylight.darkness);
    this.aimHeadlamp(frame, daylight.darkness);
  }

  /** One real light for the player's headlights; everyone else only gets glowing lenses. */
  private aimHeadlamp(frame: ViewFrame, darkness: number): void {
    const focus = frame.vehicles.find((vehicle) => vehicle.id === frame.focusId);
    this.headlamp.intensity = focus ? darkness * HEADLAMP_CANDELA : 0;
    if (!focus) return;

    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(
      new THREE.Quaternion(...focus.quaternion),
    );
    this.headlamp.position.set(...focus.position).addScaledVector(forward, 1.5);
    this.headlamp.position.y += 0.6;
    this.headlamp.target.position.copy(this.headlamp.position).addScaledVector(forward, 20);
    this.headlamp.target.position.y -= 3;
  }
}

function damping(stiffness: number, deltaSeconds: number): number {
  return 1 - Math.exp(-stiffness * deltaSeconds);
}

function keepInsideArena(point: THREE.Vector3, groundY: number): void {
  point.x = clamp(
    point.x,
    ARENA_BOUNDS.minX + CAMERA_FENCE_GAP,
    ARENA_BOUNDS.maxX - CAMERA_FENCE_GAP,
  );
  point.z = clamp(
    point.z,
    ARENA_BOUNDS.minZ + CAMERA_FENCE_GAP,
    ARENA_BOUNDS.maxZ - CAMERA_FENCE_GAP,
  );
  point.y = Math.max(point.y, groundY + CAMERA_MIN_HEIGHT);
}

const PICKUP_BUILDERS: Readonly<
  Record<PickupLook, (healMaterial: THREE.Material) => THREE.Object3D>
> = {
  coin() {
    const geometry = new THREE.CylinderGeometry(0.85, 0.85, 0.16, 20);
    geometry.rotateX(Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({
      color: 0xf6b21b,
      emissive: 0x7a4a00,
      roughness: 0.35,
      metalness: 0.7,
    });
    return new THREE.Mesh(geometry, material);
  },

  heal(material) {
    const plate = new THREE.Mesh(
      new RoundedBoxGeometry(1.48, 1.48, 0.32, 2, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x243a34, roughness: 0.53, metalness: 0.32 }),
    );
    return new THREE.Group().add(
      plate,
      new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.28, 0.43), material),
      new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.08, 0.43), material),
    );
  },

  crate() {
    const crate = new THREE.Mesh(
      new RoundedBoxGeometry(1.38, 1.3, 1.38, 2, 0.13),
      new THREE.MeshStandardMaterial({
        color: 0x58329e,
        emissive: 0x2b1556,
        roughness: 0.52,
        metalness: 0.24,
      }),
    );
    const metal = new THREE.MeshStandardMaterial({
      color: 0x333b4a,
      metalness: 0.55,
      roughness: 0.48,
    });
    const marker = new THREE.MeshStandardMaterial({
      color: 0xffc368,
      emissive: 0xda722e,
      emissiveIntensity: 0.65,
      roughness: 0.41,
    });
    const frame = new THREE.Group();
    frame.add(crate);
    const bandGeometry = new RoundedBoxGeometry(1.54, 0.22, 1.54, 1, 0.09);
    for (const height of [-0.47, 0.47]) {
      const band = new THREE.Mesh(bandGeometry, metal);
      band.position.y = height;
      frame.add(band);
    }
    const markerGeometry = new THREE.BoxGeometry(1.32, 0.16, 1.42);
    frame.add(new THREE.Mesh(markerGeometry, marker));
    frame.rotation.z = 0.24;
    return new THREE.Group().add(frame);
  },
};

const THUMBNAIL_WIDTH = 320;
const THUMBNAIL_HEIGHT = 180;

/** Renders a showroom picture of every vehicle, as data URLs, for the shop tiles. */
export function renderVehicleThumbnails(assets?: VehicleAssets): Record<VehicleKind, string> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT, false);

  const scene = new THREE.Scene();
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
  keyLight.position.set(4, 6, 5);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1.3), keyLight);
  const camera = new THREE.PerspectiveCamera(32, THUMBNAIL_WIDTH / THUMBNAIL_HEIGHT, 0.1, 100);

  const pictures = {} as Record<VehicleKind, string>;
  for (const kind of VEHICLE_KINDS) {
    const model = new VehicleModel(vehicleSpec(kind), 0, assets?.get(kind));
    scene.add(model.root);
    const reach = model.length * 1.25 + 2.4;
    camera.position.set(reach * 0.75, model.height * 0.9 + 1.2, reach * 0.75);
    camera.lookAt(0, 0.1, 0.4);
    renderer.render(scene, camera);
    pictures[kind] = renderer.domElement.toDataURL('image/png');
    scene.remove(model.root);
    model.dispose();
  }
  renderer.dispose();
  return pictures;
}
