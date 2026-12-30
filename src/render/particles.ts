import * as THREE from 'three';

export interface ParticleBurst {
  readonly origin: THREE.Vector3;
  readonly count: number;
  readonly colors: readonly number[];
  /** Initial speed range, in metres per second. */
  readonly speed: readonly [min: number, max: number];
  /** Size range at birth, in metres. */
  readonly size: readonly [min: number, max: number];
  /** Lifetime range, in seconds. */
  readonly life: readonly [min: number, max: number];
  /** Direction the burst leans toward. Particles scatter around it by `spread`. */
  readonly direction?: THREE.Vector3;
  /** 0 fires straight along `direction`; 1 scatters in every direction. */
  readonly spread?: number;
  /** How far from `origin` particles may start, in metres. */
  readonly scatter?: number;
}

interface Particle {
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly spin: THREE.Vector3;
  readonly rotation: THREE.Euler;
  readonly color: THREE.Color;
  size: number;
  age: number;
  life: number;
}

export interface ParticleBehaviour {
  readonly capacity: number;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
  /** Downward acceleration. Negative values make particles rise. */
  readonly gravity: number;
  /** Fraction of speed lost per second. */
  readonly drag: number;
  /** Size at the end of life, as a multiple of the size at birth. */
  readonly growth: number;
  /** The height particles bounce off, or null to let them fall forever. */
  readonly floorY: number | null;
}

const UP = new THREE.Vector3(0, 1, 0);
const BOUNCE = 0.35;

/** A fixed-size pool of particles drawn in one draw call. Old particles are recycled first. */
export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly particles: Particle[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private nextSlot = 0;

  constructor(private readonly behaviour: ParticleBehaviour) {
    this.mesh = new THREE.InstancedMesh(behaviour.geometry, behaviour.material, behaviour.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(0xffffff));
  }

  emit(burst: ParticleBurst): void {
    const lean = burst.direction ?? UP;
    const spread = burst.spread ?? 1;
    for (let index = 0; index < burst.count; index++) {
      const direction = randomUnitVector().multiplyScalar(spread).add(lean).normalize();
      const scatter = randomUnitVector().multiplyScalar((burst.scatter ?? 0) * Math.random());
      const particle: Particle = {
        position: burst.origin.clone().add(scatter),
        velocity: direction.multiplyScalar(between(burst.speed)),
        spin: randomUnitVector().multiplyScalar(8),
        rotation: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        color: new THREE.Color(pick(burst.colors)),
        size: between(burst.size),
        age: 0,
        life: between(burst.life),
      };
      this.particles[this.nextSlot] = particle;
      this.nextSlot = (this.nextSlot + 1) % this.behaviour.capacity;
    }
  }

  update(deltaSeconds: number): void {
    const { gravity, drag, growth, floorY } = this.behaviour;
    const keptSpeed = Math.max(0, 1 - drag * deltaSeconds);
    let drawn = 0;

    for (const particle of this.particles) {
      particle.age += deltaSeconds;
      if (particle.age >= particle.life) continue;

      particle.velocity.y -= gravity * deltaSeconds;
      particle.velocity.multiplyScalar(keptSpeed);
      particle.position.addScaledVector(particle.velocity, deltaSeconds);
      if (floorY !== null && particle.position.y < floorY && particle.velocity.y < 0) {
        particle.position.y = floorY;
        particle.velocity.y *= -BOUNCE;
        particle.velocity.multiplyScalar(0.7);
      }
      particle.rotation.x += particle.spin.x * deltaSeconds;
      particle.rotation.y += particle.spin.y * deltaSeconds;

      const progress = particle.age / particle.life;
      // Particles shrink away over the last third of their life instead of popping out.
      const fade = Math.min(1, (1 - progress) * 3);
      const size = particle.size * (1 + (growth - 1) * progress) * fade;
      this.matrix.compose(
        particle.position,
        this.quaternion.setFromEuler(particle.rotation),
        this.scale.setScalar(size),
      );
      this.mesh.setMatrixAt(drawn, this.matrix);
      this.mesh.setColorAt(drawn, particle.color);
      drawn += 1;
    }

    this.mesh.count = drawn;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear(): void {
    this.particles.length = 0;
    this.nextSlot = 0;
    this.mesh.count = 0;
  }
}

function between(range: readonly [number, number]): number {
  return range[0] + Math.random() * (range[1] - range[0]);
}

function pick(colors: readonly number[]): number {
  return colors[Math.floor(Math.random() * colors.length)] ?? 0xffffff;
}

function randomUnitVector(): THREE.Vector3 {
  return new THREE.Vector3().randomDirection();
}
