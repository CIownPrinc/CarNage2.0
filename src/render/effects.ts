import * as THREE from 'three';
import type { Vec3Tuple } from '../shared/geometry';
import { clamp } from '../shared/geometry';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import { vehicleSpec } from '../vehicles/vehicleCatalog';
import { ParticlePool } from './particles';

interface Blast {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly maxRadius: number;
  readonly lifetime: number;
  age: number;
}

const FIRE_COLORS = [0xffc34d, 0xff7a1a, 0xff4d1a, 0xffe08a] as const;
const BLAST_COLORS = [0xffb347, 0xff7a2f, 0xffd76a, 0xff5a36] as const;
const SMOKE_COLORS = [0x2b2b2b, 0x4a4a4a, 0x1a1a1a] as const;
const LIGHT_SMOKE_COLORS = [0x9a9a9a, 0x7c7c7c, 0xb5b5b5] as const;
const SPARK_COLORS = [0xfff4c2, 0xffe08a, 0xffb347] as const;
const SHIELD_COLORS = [0x4fd8ff, 0xb8f1ff, 0xffffff] as const;
const NITRO_COLORS = [0x58c8ff, 0x9be2ff, 0xffffff] as const;
const WRECK_COLORS = [0x17171a, 0x8a8f96] as const;
const DUST_COLORS = [0xb0967a, 0x8f7961, 0xc8ad8b] as const;
const DUST_PUFFS_PER_SECOND = 28;

const REFERENCE_MASS = 600;
const BASE_EXPLOSION_RADIUS = 6;
/** Vehicles at least this heavy also send a ring across the ground when they blow. */
const HEAVY_MASS = 2000;

/** Health fractions below which a vehicle smokes, and how many puffs a second it gives off. */
const SMOKING_HEALTH = 0.5;
const BURNING_HEALTH = 0.25;
const SMOKE_PUFFS_PER_SECOND = 9;
const BURNING_PUFFS_PER_SECOND = 22;
const NITRO_PUFFS_PER_SECOND = 45;

/** Explosions, sparks, smoke, and debris. Purely decorative: nothing here affects the match. */
export class Effects {
  readonly root = new THREE.Group();
  private readonly blasts: Blast[] = [];
  private readonly sphere = new THREE.SphereGeometry(1, 12, 8);
  private readonly ring = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);

  private readonly debris = new ParticlePool({
    capacity: 420,
    geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshStandardMaterial({ roughness: 0.8 }),
    gravity: 22,
    drag: 0.3,
    growth: 1,
    floorY: 0.1,
  });
  private readonly fire = new ParticlePool({
    capacity: 520,
    geometry: new THREE.IcosahedronGeometry(0.5, 0),
    material: new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    gravity: -3,
    drag: 2.4,
    growth: 0.25,
    floorY: null,
  });
  private readonly smoke = new ParticlePool({
    capacity: 520,
    geometry: new THREE.IcosahedronGeometry(0.5, 1),
    material: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false }),
    gravity: -2.4,
    drag: 1.1,
    growth: 2.8,
    floorY: null,
  });

  constructor() {
    this.root.add(this.debris.mesh, this.fire.mesh, this.smoke.mesh);
  }

  update(deltaSeconds: number): void {
    this.debris.update(deltaSeconds);
    this.fire.update(deltaSeconds);
    this.smoke.update(deltaSeconds);
    this.animateBlasts(deltaSeconds);
  }

  clear(): void {
    this.debris.clear();
    this.fire.clear();
    this.smoke.clear();
    for (const blast of this.blasts.splice(0)) this.removeBlast(blast);
  }

  /** Blows up a vehicle. Bigger vehicles make bigger blasts, and no two look quite alike. */
  explode(position: Vec3Tuple, kind: VehicleKind): void {
    const spec = vehicleSpec(kind);
    const scale = Math.cbrt(spec.handling.mass / REFERENCE_MASS);
    const origin = new THREE.Vector3(...position);

    const fireballs = 1 + Math.floor(Math.random() * 3);
    for (let index = 0; index < fireballs; index++) {
      const offset = new THREE.Vector3().randomDirection().multiplyScalar(scale * 1.4);
      offset.y = Math.abs(offset.y);
      this.addBlast(
        origin.clone().add(offset),
        pick(BLAST_COLORS),
        BASE_EXPLOSION_RADIUS * scale * (0.6 + Math.random() * 0.5),
        0.45 + Math.random() * 0.35,
        this.sphere,
      );
    }
    this.addBlast(origin, 0xfff4c2, BASE_EXPLOSION_RADIUS * scale * 0.5, 0.3, this.sphere);
    if (spec.handling.mass >= HEAVY_MASS) this.shockwave(position, 0xffb347, 16 * scale);

    this.debris.emit({
      origin,
      count: Math.round((10 + Math.random() * 8) * scale),
      colors: [spec.paint.body, spec.paint.body, spec.paint.trim, ...WRECK_COLORS],
      speed: [5, 12 * Math.sqrt(scale)],
      size: [0.15, 0.45 * scale],
      life: [0.9, 1.9],
      scatter: scale,
    });
    this.fire.emit({
      origin,
      count: Math.round(16 * scale),
      colors: FIRE_COLORS,
      speed: [2, 9],
      size: [0.6, 1.3 * scale],
      life: [0.35, 0.9],
      scatter: scale,
    });
    this.smoke.emit({
      origin,
      count: Math.round(12 * scale),
      colors: SMOKE_COLORS,
      speed: [1, 4],
      size: [0.8, 1.5 * scale],
      life: [1.2, 2.6],
      scatter: scale,
    });
  }

  /** Sparks and paint chips where a bumper lands. Harder hits throw more of both. */
  impact(position: Vec3Tuple, damage: number, victimKind: VehicleKind, isBlocked: boolean): void {
    const origin = new THREE.Vector3(...position);
    const paint = vehicleSpec(victimKind).paint;
    this.fire.emit({
      origin,
      count: Math.round(clamp(5 + damage * 0.35, 5, 26)),
      colors: isBlocked ? SHIELD_COLORS : SPARK_COLORS,
      speed: [4, 9 + damage * 0.12],
      size: [0.12, 0.3],
      life: [0.15, 0.45],
    });
    this.addBlast(
      origin,
      isBlocked ? 0x4fd8ff : 0xffe08a,
      clamp(0.8 + damage * 0.03, 0.8, 3),
      0.2,
      this.sphere,
    );
    if (isBlocked) return;
    this.debris.emit({
      origin,
      count: Math.round(clamp(damage / 9, 1, 9)),
      colors: [paint.body, paint.trim],
      speed: [3, 8],
      size: [0.08, 0.22],
      life: [0.6, 1.2],
    });
  }

  /** A ring racing outward across the ground. */
  shockwave(position: Vec3Tuple, color: number, radius: number): void {
    const origin = new THREE.Vector3(position[0], position[1] + 0.3, position[2]);
    this.addBlast(origin, color, radius, 0.55, this.ring);
  }

  /** A puff of glitter where a pickup was collected. */
  sparkle(position: Vec3Tuple, colors: readonly number[]): void {
    this.fire.emit({
      origin: new THREE.Vector3(position[0], position[1] + 1.3, position[2]),
      count: 12,
      colors,
      speed: [2, 6],
      size: [0.15, 0.35],
      life: [0.3, 0.7],
    });
  }

  /** Engine smoke for a damaged vehicle. Call every frame with the hood's world position. */
  smoulder(hood: THREE.Vector3, healthFraction: number, deltaSeconds: number): void {
    if (healthFraction >= SMOKING_HEALTH) return;
    const isBurning = healthFraction < BURNING_HEALTH;
    const rate = isBurning ? BURNING_PUFFS_PER_SECOND : SMOKE_PUFFS_PER_SECOND;
    if (Math.random() < rate * deltaSeconds) {
      this.smoke.emit({
        origin: hood,
        count: 1,
        colors: isBurning ? SMOKE_COLORS : LIGHT_SMOKE_COLORS,
        speed: [0.5, 1.6],
        size: [0.35, 0.7],
        life: [0.8, 1.7],
        spread: 0.4,
      });
    }
    if (isBurning && Math.random() < rate * 0.5 * deltaSeconds) {
      this.fire.emit({
        origin: hood,
        count: 1,
        colors: FIRE_COLORS,
        speed: [0.5, 2],
        size: [0.3, 0.6],
        life: [0.2, 0.5],
        spread: 0.5,
      });
    }
  }

  /** The trail behind a vehicle on nitro. `backward` points out of its exhaust. */
  nitroTrail(exhaust: THREE.Vector3, backward: THREE.Vector3, deltaSeconds: number): void {
    if (Math.random() >= NITRO_PUFFS_PER_SECOND * deltaSeconds) return;
    this.fire.emit({
      origin: exhaust,
      count: 1,
      colors: NITRO_COLORS,
      speed: [3, 7],
      size: [0.25, 0.5],
      life: [0.15, 0.4],
      direction: backward,
      spread: 0.25,
    });
  }

  tyreDust(contact: THREE.Vector3, slip: number, deltaSeconds: number): void {
    if (Math.random() >= DUST_PUFFS_PER_SECOND * slip * deltaSeconds) return;
    this.smoke.emit({
      origin: contact,
      count: 1,
      colors: DUST_COLORS,
      speed: [0.5, 2.2],
      size: [0.28, 0.56],
      life: [0.32, 0.66],
      spread: 1.2,
    });
  }

  private addBlast(
    position: THREE.Vector3,
    color: number,
    maxRadius: number,
    lifetime: number,
    geometry: THREE.BufferGeometry,
  ): void {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    mesh.scale.setScalar(0.01);
    this.root.add(mesh);
    this.blasts.push({ mesh, maxRadius, lifetime, age: 0 });
  }

  private animateBlasts(deltaSeconds: number): void {
    for (const blast of [...this.blasts]) {
      blast.age += deltaSeconds;
      const progress = blast.age / blast.lifetime;
      if (progress >= 1) {
        this.removeBlast(blast);
        this.blasts.splice(this.blasts.indexOf(blast), 1);
        continue;
      }
      blast.mesh.scale.setScalar(blast.maxRadius * (0.2 + 0.8 * Math.sqrt(progress)));
      blast.mesh.material.opacity = 1 - progress;
    }
  }

  private removeBlast(blast: Blast): void {
    this.root.remove(blast.mesh);
    blast.mesh.material.dispose();
  }
}

function pick(colors: readonly number[]): number {
  return colors[Math.floor(Math.random() * colors.length)] ?? 0xffffff;
}
