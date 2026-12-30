import * as THREE from 'three';
import type { VehicleKind, VehicleSpec } from '../vehicles/vehicleCatalog';
import { BUMPER_LENGTH, CHASSIS_CENTER_HEIGHT } from '../vehicles/vehicleRig';

const GLASS = 0x1c2733;
const TYRE = 0x17171a;
const STEEL = 0x8a8f96;
const SPIKE = 0xd9dde2;
const HEADLIGHT = 0xfff3c4;
const TAIL_LIGHT = 0xd8261c;
const SOOT = 0x1a1612;

const WHEEL_WIDTH = 0.32;
const SPIKE_COUNT = 5;
/** The axle rides this far below the chassis floor once the suspension has settled. */
const AXLE_BELOW_FLOOR = 0.1;
const AXLE_POSITION_FRACTION = 0.32;

/** Health fractions at which the body takes on another round of dents. */
const DENT_THRESHOLDS = [0.7, 0.45, 0.2] as const;
const PANELS_DENTED_PER_LEVEL = 2;
const DENT_TILT = 0.11;
const DENT_SHIFT = 0.07;
const DENT_SQUASH = 0.1;
const SOOT_PER_LEVEL = 0.22;

type Panel = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const WHEEL_PIVOTS = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'] as const;
const AURA_VERT = `
  varying vec3 normalView;
  varying vec3 eye;
  void main() {
    vec4 point = modelViewMatrix * vec4(position, 1.0);
    normalView = normalize(normalMatrix * normal);
    eye = normalize(-point.xyz);
    gl_Position = projectionMatrix * point;
  }
`;
const AURA_FRAG = `
  uniform vec3 tint;
  uniform float strength;
  varying vec3 normalView;
  varying vec3 eye;
  void main() {
    float rim = 1.0 - abs(dot(normalize(normalView), normalize(eye)));
    gl_FragColor = vec4(tint, strength * pow(rim, 3.2));
    #include <colorspace_fragment>
  }
`;

/** A low-poly vehicle built from primitives, in the same frame as its physics body. */
export class VehicleModel {
  readonly root = new THREE.Group();
  private readonly wheels: { node: THREE.Object3D; height: number; isFront: boolean }[] = [];
  private readonly panels: Panel[] = [];
  private readonly importedPaint = new Set<THREE.MeshStandardMaterial>();
  private readonly importedLamps = new Set<THREE.MeshStandardMaterial>();
  private readonly ownedMaterials = new Set<THREE.Material>();
  private readonly ownedGeometries = new Set<THREE.BufferGeometry>();
  private readonly hood: THREE.Object3D | undefined;
  private readonly exhaust: THREE.Object3D | undefined;
  private readonly lamps = new THREE.MeshStandardMaterial({
    color: HEADLIGHT,
    emissive: HEADLIGHT,
    emissiveIntensity: 0.2,
  });
  private readonly flame: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  private readonly aura: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly auraUniforms = {
    tint: { value: new THREE.Color() },
    strength: { value: 0 },
  };
  private readonly floorY: number;
  private dentLevel = 0;

  /** `seed` makes two vehicles of the same kind dent differently. */
  constructor(
    private readonly spec: VehicleSpec,
    private readonly seed: number,
    asset?: THREE.Group,
  ) {
    this.floorY = CHASSIS_CENTER_HEIGHT - spec.handling.height / 2;
    if (asset) {
      const body = asset.clone(true);
      this.root.add(body);
      this.hood = body.getObjectByName('Anchor_Hood');
      this.exhaust = body.getObjectByName('Anchor_Exhaust');
      this.copyMaterials(body.getObjectByName('BodyPaint'), this.importedPaint);
      this.copyMaterials(body.getObjectByName('Headlights'), this.importedLamps);
      for (const name of WHEEL_PIVOTS) {
        const wheel = body.getObjectByName(name);
        if (wheel) this.trackWheel(wheel);
      }
    } else {
      BODY_BUILDERS[spec.kind](this);
      this.addBumper();
      if (spec.kind !== 'tank') this.addWheels();
      this.root.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        this.ownedGeometries.add(part.geometry as THREE.BufferGeometry);
        const materials = part.material as THREE.Material | THREE.Material[];
        for (const material of Array.isArray(materials) ? materials : [materials]) {
          this.ownedMaterials.add(material);
        }
      });
    }
    this.root.traverse((part) => {
      part.castShadow = true;
    });
    this.flame = this.addFlame();
    this.aura = this.addAura();
    this.ownedGeometries.add(this.flame.geometry);
    this.ownedGeometries.add(this.aura.geometry);
    this.ownedMaterials.add(this.flame.material);
    this.ownedMaterials.add(this.aura.material);
    this.ownedMaterials.add(this.lamps);
  }

  dispose(): void {
    for (const geometry of this.ownedGeometries) geometry.dispose();
    for (const material of this.ownedMaterials) material.dispose();
  }

  private copyMaterials(
    root: THREE.Object3D | undefined,
    target: Set<THREE.MeshStandardMaterial>,
  ): void {
    root?.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshStandardMaterial))
        return;
      const copy = part.material.clone();
      part.material = copy;
      target.add(copy);
      this.ownedMaterials.add(copy);
    });
  }

  get width(): number {
    return this.spec.handling.width;
  }

  get height(): number {
    return this.spec.handling.height;
  }

  get length(): number {
    return this.spec.handling.length;
  }

  get bodyPaint(): number {
    return this.spec.paint.body;
  }

  get trimPaint(): number {
    return this.spec.paint.trim;
  }

  /** Where engine smoke comes out, in the model's own frame. */
  get hoodPosition(): THREE.Vector3 {
    if (this.hood) return this.root.worldToLocal(this.hood.getWorldPosition(new THREE.Vector3()));
    return new THREE.Vector3(0, this.floorY + this.height * 0.75, this.length * 0.3);
  }

  /** Where the nitro flame comes out, in the model's own frame. */
  get exhaustPosition(): THREE.Vector3 {
    if (this.exhaust)
      return this.root.worldToLocal(this.exhaust.getWorldPosition(new THREE.Vector3()));
    return new THREE.Vector3(0, this.floorY + this.height * 0.2, -this.length / 2 - 0.2);
  }

  get tyreDustPosition(): THREE.Vector3 {
    return new THREE.Vector3(0, this.floorY - this.spec.handling.wheelRadius, -this.length * 0.32);
  }

  /** Animates the pivots from the shared simulation's observed wheel movement. */
  animateWheels(distance: number, steering: number, frontTravel: number, rearTravel: number): void {
    const angle = distance / this.spec.handling.wheelRadius;
    for (const { node, height, isFront } of this.wheels) {
      node.rotation.x = (node.rotation.x + angle) % (2 * Math.PI);
      node.rotation.y = isFront ? steering : 0;
      node.position.y = height + (isFront ? frontTravel : rearTravel);
    }
  }

  private trackWheel(node: THREE.Object3D): void {
    node.rotation.order = 'YXZ';
    this.wheels.push({ node, height: node.position.y, isFront: node.position.z > 0 });
  }

  /** Dents and blackens the body as health drops. Damage is never undone by healing. */
  showHealth(healthFraction: number): void {
    const level = DENT_THRESHOLDS.filter((threshold) => healthFraction < threshold).length;
    while (this.dentLevel < level) {
      this.dentLevel += 1;
      this.dent(this.dentLevel);
      for (const material of this.importedPaint) {
        material.color.lerp(new THREE.Color(SOOT), SOOT_PER_LEVEL * 0.75);
        material.roughness = Math.min(1, material.roughness + 0.12);
      }
    }
  }

  /** `brightness` runs from 0 (day) to 1 (night). */
  showHeadlights(brightness: number): void {
    this.lamps.emissiveIntensity = 0.2 + brightness * 3;
    for (const lamp of this.importedLamps) lamp.emissiveIntensity = 0.45 + brightness * 2;
  }

  showNitro(isBoosting: boolean, seconds: number): void {
    this.flame.visible = isBoosting;
    if (!isBoosting) return;
    const flicker = 0.8 + 0.35 * Math.sin(seconds * 47 + this.seed);
    this.flame.scale.set(flicker, flicker, 0.9 + 0.5 * Math.sin(seconds * 31 + this.seed));
  }

  /** Wraps the vehicle in a glowing bubble of `color`, or removes it when null. */
  showAura(color: number | null, seconds: number): void {
    this.aura.visible = color !== null;
    if (color === null) return;
    this.auraUniforms.tint.value.setHex(color);
    this.auraUniforms.strength.value = 0.57 + 0.11 * Math.sin(seconds * 6);
  }

  /** Adds a box whose bottom face sits `aboveFloor` over the chassis floor. */
  addBox(size: Size, color: number, aboveFloor: number, z = 0, x = 0): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), paint(color));
    mesh.position.set(x, this.floorY + aboveFloor + size[1] / 2, z);
    this.root.add(mesh);
    this.panels.push(mesh);
  }

  /** Adds a squashed sphere centred `aboveFloor` over the chassis floor. */
  addDome(radii: Size, color: number, aboveFloor: number, z = 0): void {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), paint(color));
    mesh.scale.set(...radii);
    mesh.position.set(0, this.floorY + aboveFloor, z);
    this.root.add(mesh);
    this.panels.push(mesh);
  }

  addLights(aboveFloor: number): void {
    const inset = this.width * 0.32;
    const y = this.floorY + aboveFloor + 0.1;
    const lens = new THREE.BoxGeometry(0.28, 0.2, 0.08);
    for (const side of [-1, 1]) {
      const head = new THREE.Mesh(lens, this.lamps);
      head.position.set(side * inset, y, this.length / 2);
      const tail = new THREE.Mesh(lens, paint(TAIL_LIGHT));
      tail.position.set(side * inset, y, -this.length / 2);
      this.root.add(head, tail);
    }
  }

  addBarrel(length: number, aboveFloor: number, z: number): void {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, length, 10), paint(STEEL));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, this.floorY + aboveFloor, z + length / 2);
    this.root.add(barrel);
  }

  private dent(level: number): void {
    const random = seededUnit(this.seed * 31 + level * 7);
    for (let count = 0; count < PANELS_DENTED_PER_LEVEL; count++) {
      const panel = this.panels[Math.floor(random() * this.panels.length)];
      if (!panel) continue;
      panel.rotation.x += (random() - 0.5) * 2 * DENT_TILT;
      panel.rotation.z += (random() - 0.5) * 2 * DENT_TILT;
      panel.position.x += (random() - 0.5) * 2 * DENT_SHIFT;
      panel.position.y -= random() * DENT_SHIFT;
      panel.scale.y *= 1 - random() * DENT_SQUASH;
    }
    for (const panel of this.panels)
      panel.material.color.lerp(new THREE.Color(SOOT), SOOT_PER_LEVEL);
  }

  private addBumper(): void {
    const plateWidth = this.width * 0.84;
    const plateHeight = this.height * 0.4;
    const plateFloor = this.height * 0.1;
    const noseZ = this.length / 2;
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(plateWidth, plateHeight, 0.16),
      paint(STEEL),
    );
    plate.position.set(0, this.floorY + plateFloor + plateHeight / 2, noseZ + 0.08);
    this.root.add(plate);

    const spikeGeometry = new THREE.ConeGeometry(plateHeight * 0.3, BUMPER_LENGTH, 6);
    for (let index = 0; index < SPIKE_COUNT; index++) {
      const spike = new THREE.Mesh(spikeGeometry, paint(SPIKE));
      spike.rotation.x = Math.PI / 2;
      const spread = (index / (SPIKE_COUNT - 1) - 0.5) * plateWidth * 0.86;
      spike.position.set(
        spread,
        this.floorY + plateFloor + plateHeight / 2,
        noseZ + BUMPER_LENGTH / 2,
      );
      this.root.add(spike);
    }
  }

  private addWheels(): void {
    const { wheelRadius } = this.spec.handling;
    const tyre = new THREE.CylinderGeometry(wheelRadius, wheelRadius, WHEEL_WIDTH, 14);
    tyre.rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(wheelRadius * 0.5, wheelRadius * 0.5, WHEEL_WIDTH, 8);
    hub.rotateZ(Math.PI / 2);

    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        const wheel = new THREE.Group();
        wheel.add(new THREE.Mesh(tyre, paint(TYRE)));
        const cap = new THREE.Mesh(hub, paint(STEEL));
        cap.position.x = side * 0.02;
        wheel.add(cap);
        wheel.position.set(
          side * (this.width / 2 - 0.05),
          this.floorY - AXLE_BELOW_FLOOR,
          end * this.length * AXLE_POSITION_FRACTION,
        );
        this.trackWheel(wheel);
        this.root.add(wheel);
      }
    }
  }

  private addFlame(): THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial> {
    const geometry = new THREE.ConeGeometry(this.width * 0.16, this.length * 0.5, 8);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, 0, -this.length * 0.25);
    const flame = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: 0x58c8ff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    flame.position.copy(this.exhaustPosition);
    flame.visible = false;
    this.root.add(flame);
    return flame;
  }

  private addAura(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
    const aura = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 12),
      new THREE.ShaderMaterial({
        vertexShader: AURA_VERT,
        fragmentShader: AURA_FRAG,
        uniforms: this.auraUniforms,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    aura.scale.set(this.width * 0.95, this.height * 1.1, this.length * 0.75);
    aura.position.y = this.floorY + this.height * 0.45;
    aura.visible = false;
    this.root.add(aura);
    return aura;
  }
}

type Size = readonly [width: number, height: number, length: number];

function paint(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true });
}

/** A tiny deterministic generator, so a given vehicle always dents the same way. */
function seededUnit(seed: number): () => number {
  let state = Math.floor(Math.abs(seed)) + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const BODY_BUILDERS: Readonly<Record<VehicleKind, (model: VehicleModel) => void>> = {
  beetle(model) {
    const { width: w, height: h, length: l } = model;
    model.addBox([w, h * 0.5, l], model.bodyPaint, 0);
    model.addDome([w * 0.47, h * 0.62, l * 0.34], model.bodyPaint, h * 0.45, -l * 0.06);
    model.addDome([w * 0.44, h * 0.3, l * 0.24], model.bodyPaint, h * 0.42, l * 0.3);
    model.addBox([w * 0.9, h * 0.22, l * 0.42], GLASS, h * 0.6, -l * 0.06);
    model.addLights(h * 0.25);
  },

  minibus(model) {
    const { width: w, height: h, length: l } = model;
    model.addBox([w, h * 0.5, l], model.bodyPaint, 0);
    model.addBox([w * 0.98, h * 0.5, l * 0.98], model.trimPaint, h * 0.5);
    model.addBox([w * 1.02, h * 0.24, l * 0.84], GLASS, h * 0.6);
    model.addBox([w * 0.8, h * 0.24, l * 1.0], GLASS, h * 0.6);
    model.addLights(h * 0.22);
  },

  pickup(model) {
    const { width: w, height: h, length: l } = model;
    model.addBox([w, h * 0.5, l], model.bodyPaint, 0);
    model.addBox([w * 0.96, h * 0.55, l * 0.3], model.bodyPaint, h * 0.5, l * 0.08);
    model.addBox([w * 0.98, h * 0.3, l * 0.24], GLASS, h * 0.62, l * 0.08);
    model.addBox([w * 0.8, h * 0.3, l * 0.31], GLASS, h * 0.62, l * 0.08);
    for (const side of [-1, 1]) {
      model.addBox([0.1, h * 0.25, l * 0.36], model.bodyPaint, h * 0.5, -l * 0.3, side * w * 0.45);
    }
    model.addBox([w, h * 0.25, 0.1], model.bodyPaint, h * 0.5, -l * 0.49);
    model.addLights(h * 0.25);
  },

  sportsCar(model) {
    const { width: w, height: h, length: l } = model;
    model.addBox([w, h * 0.55, l], model.bodyPaint, 0);
    model.addBox([w * 0.82, h * 0.45, l * 0.36], GLASS, h * 0.55, -l * 0.1);
    model.addBox([w * 0.3, 0.04, l * 0.98], model.trimPaint, h * 0.55);
    model.addBox([w * 0.3, 0.04, l * 0.3], model.trimPaint, h * 1.0, -l * 0.1);
    model.addBox([w * 0.95, 0.08, 0.5], model.trimPaint, h * 0.95, -l * 0.46);
    model.addLights(h * 0.28);
  },

  truck(model) {
    const { width: w, height: h, length: l } = model;
    model.addBox([w * 0.9, h * 0.25, l], TYRE, 0);
    model.addBox([w, h * 0.75, l * 0.3], model.bodyPaint, h * 0.2, l * 0.33);
    model.addBox([w * 1.02, h * 0.25, l * 0.2], GLASS, h * 0.62, l * 0.36);
    model.addBox([w * 0.8, h * 0.25, l * 0.31], GLASS, h * 0.62, l * 0.33);
    model.addBox([w * 0.96, h * 0.55, l * 0.6], model.trimPaint, h * 0.25, -l * 0.17);
    for (const side of [-1, 1]) {
      model.addBox([0.16, h * 0.5, 0.16], STEEL, h * 0.7, l * 0.16, side * w * 0.42);
    }
    model.addLights(h * 0.28);
  },

  tank(model) {
    const { width: w, height: h, length: l } = model;
    model.addBox([w * 0.72, h * 0.6, l * 0.96], model.bodyPaint, h * 0.1);
    for (const side of [-1, 1]) {
      model.addBox([w * 0.2, h * 0.62, l], model.trimPaint, -0.45, 0, side * w * 0.42);
      model.addBox([w * 0.24, 0.1, l * 0.98], model.bodyPaint, h * 0.4, 0, side * w * 0.42);
    }
    model.addBox([w * 0.5, h * 0.42, l * 0.36], model.bodyPaint, h * 0.7, -l * 0.04);
    model.addBox([w * 0.2, h * 0.14, l * 0.14], model.trimPaint, h * 1.12, -l * 0.08);
    model.addBarrel(l * 0.62, h * 0.92, l * 0.12);
    model.addLights(h * 0.3);
  },
};
