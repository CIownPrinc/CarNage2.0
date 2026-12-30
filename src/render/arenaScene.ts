import * as THREE from 'three';
import type { ArenaMap } from '../arena/arenaMap';
import { ARENA_BOUNDS, FENCE_HEIGHT } from '../arena/arenaMap';
import type { StaticBox, Surface } from '../arena/staticBoxes';
import type { Rect } from '../shared/geometry';
import { seededRandom } from '../shared/random';
import { buildScrapyardDressing } from './scrapyardDressing';
import {
  chainLinkTexture,
  hazardStripeTexture,
  speckledTexture,
  yardSurfaceTextures,
  yardTireWearTexture,
} from './textures';

const ARENA_SIZE = ARENA_BOUNDS.maxX - ARENA_BOUNDS.minX;
const HALF_ARENA = ARENA_SIZE / 2;
const TEXTURE_TILE_METRES = 10;
const FLOOR_UNDERSIDE_Y = -8;

const FENCE_POST_SPACING = 12;
const CHAIN_LINK_METRES = 0.9;

const PIT_RIM_WIDTH = 1.2;
const PIT_RIM_HEIGHT = 0.08;
const PIT_GLOW_DEPTH = 7;
const PIT_GLOW_COLOR = 0xff4a1c;
const HAZARD_STRIPE_METRES = 2.4;

const SKYLINE_SEED = 1978;
const TOWER_COUNT = 46;
const SMOKESTACK_COUNT = 7;
const FACTORY_COUNT = 5;

const CONCRETE = 0x8d9096;
const TOWER_WALL = 0xc5cad0;
const TOWER_WINDOW = 0x3c4a5d;
const LIT_WINDOW = 0xffc66b;
const FACTORY_ROOF = 0x2b3038;
const STACK_BAND = 0xe2512f;
const OUTSKIRTS = 0x8b8479;

/** Everything in the arena that never moves: ground, pits, obstacles, fence, and the skyline. */
export class ArenaScene {
  readonly root = new THREE.Group();
  private readonly scrapyard: ReturnType<typeof buildScrapyardDressing> | undefined;
  private readonly windowGlass = new THREE.MeshStandardMaterial({
    color: TOWER_WINDOW,
    emissive: LIT_WINDOW,
    emissiveIntensity: 0,
    roughness: 0.6,
  });
  private readonly pitGlow = new THREE.MeshBasicMaterial({ color: PIT_GLOW_COLOR });

  constructor(map: ArenaMap, boxes: readonly StaticBox[]) {
    this.scrapyard = map.id === 'scrapyard' ? buildScrapyardDressing() : undefined;
    this.root.add(
      buildTerrain(map, boxes),
      buildSurroundings(),
      buildFence(),
      this.buildPits(map.pits),
    );
    if (this.scrapyard) {
      this.root.add(this.scrapyard.root, buildTireWear(), buildLateCacheMarking(map));
    } else {
      this.root.add(this.buildSkyline());
    }
  }

  /** `darkness` runs from 0 (day) to 1 (night); `seconds` drives the pit glow's pulse. */
  animate(darkness: number, seconds: number): void {
    this.scrapyard?.animate(seconds);
    this.windowGlass.emissiveIntensity = darkness * 1.4;
    const pulse = 0.75 + 0.25 * Math.sin(seconds * 2.2);
    this.pitGlow.color.setHex(PIT_GLOW_COLOR).multiplyScalar(pulse);
  }

  /** Frees GPU memory held by this arena. Call when swapping to another map. */
  dispose(): void {
    const materials = new Set<THREE.Material>();
    const geometries = new Set<THREE.BufferGeometry>();
    const textures = new Set<THREE.Texture>();
    this.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      geometries.add(object.geometry as THREE.BufferGeometry);
      const used = (
        Array.isArray(object.material) ? object.material : [object.material]
      ) as THREE.Material[];
      for (const material of used) {
        materials.add(material);
        if (
          material instanceof THREE.MeshStandardMaterial ||
          material instanceof THREE.MeshBasicMaterial
        ) {
          if (material.map) textures.add(material.map);
        }
        if (material instanceof THREE.MeshStandardMaterial) {
          if (material.bumpMap) textures.add(material.bumpMap);
          if (material.roughnessMap) textures.add(material.roughnessMap);
        }
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
  }

  /** A glowing floor far down each pit and warning stripes around its rim. */
  private buildPits(pits: readonly Rect[]): THREE.Group {
    const stripes = hazardStripeTexture();
    const group = new THREE.Group();
    for (const pit of pits) {
      const width = pit.maxX - pit.minX;
      const depth = pit.maxZ - pit.minZ;
      const centerX = (pit.minX + pit.maxX) / 2;
      const centerZ = (pit.minZ + pit.maxZ) / 2;

      const glow = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), this.pitGlow);
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(centerX, -PIT_GLOW_DEPTH, centerZ);
      group.add(glow);

      const outer = PIT_RIM_WIDTH;
      const rims: readonly (readonly [number, number, number, number])[] = [
        [centerX, pit.minZ - outer / 2, width + outer * 2, outer],
        [centerX, pit.maxZ + outer / 2, width + outer * 2, outer],
        [pit.minX - outer / 2, centerZ, outer, depth],
        [pit.maxX + outer / 2, centerZ, outer, depth],
      ];
      for (const [x, z, rimWidth, rimDepth] of rims) {
        const geometry = new THREE.BoxGeometry(rimWidth, PIT_RIM_HEIGHT, rimDepth);
        tileTexture(geometry, rimWidth, rimDepth, HAZARD_STRIPE_METRES);
        const rim = new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.8 }),
        );
        rim.position.set(x, PIT_RIM_HEIGHT / 2, z);
        rim.receiveShadow = true;
        group.add(rim);
      }
    }
    return group;
  }

  private buildSkyline(): THREE.Group {
    const random = seededRandom(SKYLINE_SEED);
    const between = (min: number, max: number) => min + random() * (max - min);
    const skyline = new THREE.Group();

    for (let index = 0; index < TOWER_COUNT; index++) {
      const tower = this.buildTower(between(14, 30), between(24, 110), between(14, 30), random);
      const angle = (index / TOWER_COUNT) * Math.PI * 2 + between(-0.05, 0.05);
      placeOnRing(tower, angle, between(150, 260));
      skyline.add(tower);
    }
    for (let index = 0; index < SMOKESTACK_COUNT; index++) {
      const stack = buildSmokestack(between(55, 85));
      placeOnRing(stack, between(0, Math.PI * 2), between(120, 150));
      skyline.add(stack);
    }
    for (let index = 0; index < FACTORY_COUNT; index++) {
      const factory = buildFactory();
      placeOnRing(factory, (index / FACTORY_COUNT) * Math.PI * 2 + 0.4, between(112, 124));
      skyline.add(factory);
    }
    return skyline;
  }

  private buildTower(
    width: number,
    height: number,
    depth: number,
    random: () => number,
  ): THREE.Group {
    const tower = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({ color: TOWER_WALL, roughness: 0.9 }),
    );
    shell.position.y = height / 2;
    tower.add(shell);

    const windowBlocks = 3 + Math.floor(random() * 5);
    for (let index = 0; index < windowBlocks; index++) {
      const blockWidth = width * (0.2 + random() * 0.4);
      const blockHeight = height * (0.05 + random() * 0.08);
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(blockWidth, blockHeight, depth + 1),
        this.windowGlass,
      );
      block.position.set(
        (random() - 0.5) * (width - blockWidth),
        height * (0.2 + random() * 0.7),
        0,
      );
      tower.add(block);
    }
    return tower;
  }
}

function buildTerrain(map: ArenaMap, boxes: readonly StaticBox[]): THREE.Group {
  const preparedYard = map.id === 'scrapyard' || map.id === 'practice-yard';
  const dirt = preparedYard ? yardSurfaceTextures('dirt') : null;
  const asphalt = preparedYard ? yardSurfaceTextures('asphalt') : null;
  const materials: Readonly<Record<Exclude<Surface, 'boundary'>, THREE.Material>> = {
    dirt: new THREE.MeshStandardMaterial({
      map: dirt?.colorMap ?? speckledTexture(map.theme.dirt, map.theme.dirtSpeckles),
      roughness: 1,
      roughnessMap: dirt?.reliefMap ?? null,
      bumpMap: dirt?.reliefMap ?? null,
      bumpScale: 0.035,
    }),
    asphalt: new THREE.MeshStandardMaterial({
      map: asphalt?.colorMap ?? speckledTexture('#4a4d55', ['#3b3e45', '#5a5e67']),
      roughness: 1,
      roughnessMap: asphalt?.reliefMap ?? null,
      bumpMap: asphalt?.reliefMap ?? null,
      bumpScale: 0.02,
    }),
    concrete: new THREE.MeshStandardMaterial({ color: CONCRETE, roughness: 0.9 }),
  };

  const terrain = new THREE.Group();
  for (const box of boxes) {
    if (box.surface === 'boundary') continue;
    const [halfX, halfY, halfZ] = box.halfExtents;
    const geometry = new THREE.BoxGeometry(halfX * 2, halfY * 2, halfZ * 2);
    tileTexture(geometry, halfX * 2, halfZ * 2, TEXTURE_TILE_METRES);
    if (preparedYard && box.quaternion[3] === 1 && box.surface !== 'concrete') {
      projectLevelSurface(geometry, box.center[0], box.center[2]);
    }

    const mesh = new THREE.Mesh(geometry, materials[box.surface]);
    mesh.position.set(...box.center);
    mesh.quaternion.set(...box.quaternion);
    mesh.receiveShadow = true;
    mesh.castShadow = box.surface === 'concrete';
    terrain.add(mesh);
  }
  return terrain;
}

function projectLevelSurface(
  geometry: THREE.BufferGeometry,
  centerX: number,
  centerZ: number,
): void {
  const uv = geometry.getAttribute('uv');
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  for (let index = 0; index < uv.count; index += 1) {
    if (normal.getY(index) < 0.99) continue;
    uv.setXY(
      index,
      (position.getX(index) + centerX) / TEXTURE_TILE_METRES,
      -(position.getZ(index) + centerZ) / TEXTURE_TILE_METRES,
    );
  }
}

function buildTireWear(): THREE.Group {
  const group = new THREE.Group();
  const texture = yardTireWearTexture();
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    opacity: 0.62,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  for (const [x, z, angle, length] of [
    [0, -18, 0.12, 34],
    [-13, 5, 1.15, 24],
    [30, 4, -0.22, 21],
    [61, 49, 0.28, 27],
    [-55, -18, -0.2, 22],
    [17, 57, 1.45, 18],
  ] as const) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.8, length), material);
    mesh.rotation.set(-Math.PI / 2, 0, angle);
    mesh.position.set(x, 0.026, z);
    group.add(mesh);
  }
  return group;
}

function buildLateCacheMarking(map: ArenaMap): THREE.Group {
  const group = new THREE.Group();
  const cache = map.crateSpots.find((spot) => spot.opensWithSecondsRemaining !== undefined);
  if (!cache) return group;
  const { x, z } = cache.position;
  const y = cache.groundY + 0.04;
  const material = new THREE.MeshBasicMaterial({ color: 0xda9849, side: THREE.DoubleSide });
  const outer = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.42, 24), material);
  outer.rotation.x = -Math.PI / 2;
  outer.position.set(x, y, z);
  group.add(outer);
  const paint = new THREE.PlaneGeometry(0.32, 1);
  for (const [dx, dz, heading] of [
    [0, -3.8, 0],
    [0, 3.8, 0],
    [-3.8, 0, Math.PI / 2],
    [3.8, 0, Math.PI / 2],
  ] as const) {
    const mark = new THREE.Mesh(paint, material);
    mark.rotation.set(-Math.PI / 2, 0, heading);
    mark.position.set(x + dx, y, z + dz);
    group.add(mark);
  }
  return group;
}

/** Repeats the texture every few metres instead of stretching one copy over the whole box. */
function tileTexture(
  geometry: THREE.BufferGeometry,
  width: number,
  depth: number,
  tileMetres: number,
): void {
  const uv = geometry.getAttribute('uv');
  for (let index = 0; index < uv.count; index++) {
    uv.setXY(index, (uv.getX(index) * width) / tileMetres, (uv.getY(index) * depth) / tileMetres);
  }
}

/** The ground outside the fence, and darkness under the arena. */
function buildSurroundings(): THREE.Group {
  const outline = new THREE.Shape()
    .moveTo(-900, -900)
    .lineTo(900, -900)
    .lineTo(900, 900)
    .lineTo(-900, 900)
    .closePath();
  const arenaHole = new THREE.Path()
    .moveTo(-HALF_ARENA, -HALF_ARENA)
    .lineTo(-HALF_ARENA, HALF_ARENA)
    .lineTo(HALF_ARENA, HALF_ARENA)
    .lineTo(HALF_ARENA, -HALF_ARENA)
    .closePath();
  outline.holes.push(arenaHole);

  const outskirts = new THREE.Mesh(
    new THREE.ShapeGeometry(outline),
    new THREE.MeshStandardMaterial({ color: OUTSKIRTS, roughness: 1 }),
  );
  outskirts.rotation.x = -Math.PI / 2;

  const abyss = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE),
    new THREE.MeshBasicMaterial({ color: 0x050505 }),
  );
  abyss.rotation.x = -Math.PI / 2;
  abyss.position.y = FLOOR_UNDERSIDE_Y - 0.05;

  return new THREE.Group().add(outskirts, abyss);
}

function buildFence(): THREE.Group {
  const links = chainLinkTexture();
  links.repeat.set(ARENA_SIZE / CHAIN_LINK_METRES, FENCE_HEIGHT / CHAIN_LINK_METRES);
  const chainLink = new THREE.MeshBasicMaterial({
    map: links,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const steel = new THREE.MeshStandardMaterial({ color: 0xa9aeb5, roughness: 0.5, metalness: 0.6 });
  const postGeometry = new THREE.CylinderGeometry(0.14, 0.14, FENCE_HEIGHT, 8);
  const capGeometry = new THREE.SphereGeometry(0.24, 10, 8);
  const railGeometry = new THREE.CylinderGeometry(0.07, 0.07, ARENA_SIZE, 6);
  railGeometry.rotateZ(Math.PI / 2);

  const fence = new THREE.Group();
  for (let side = 0; side < 4; side++) {
    const run = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_SIZE, FENCE_HEIGHT), chainLink);
    panel.position.y = FENCE_HEIGHT / 2;
    const rail = new THREE.Mesh(railGeometry, steel);
    rail.position.y = FENCE_HEIGHT;
    run.add(panel, rail);

    for (let along = -HALF_ARENA; along <= HALF_ARENA; along += FENCE_POST_SPACING) {
      const post = new THREE.Mesh(postGeometry, steel);
      post.position.set(along, FENCE_HEIGHT / 2, 0);
      const cap = new THREE.Mesh(capGeometry, steel);
      cap.position.set(along, FENCE_HEIGHT + 0.1, 0);
      run.add(post, cap);
    }

    run.rotation.y = (side * Math.PI) / 2;
    run.position.set(
      Math.sin(run.rotation.y) * HALF_ARENA,
      0,
      Math.cos(run.rotation.y) * HALF_ARENA,
    );
    fence.add(run);
  }
  return fence;
}

function placeOnRing(object: THREE.Object3D, angle: number, distance: number): void {
  object.position.set(Math.cos(angle) * distance, 0, Math.sin(angle) * distance);
  object.lookAt(0, 0, 0);
}

function buildSmokestack(height: number): THREE.Group {
  const stack = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(2.4, 3.6, height, 12),
    new THREE.MeshStandardMaterial({ color: 0xb7a58f, roughness: 0.9 }),
  );
  shaft.position.y = height / 2;
  stack.add(shaft);

  const bandMaterial = new THREE.MeshStandardMaterial({ color: STACK_BAND, roughness: 0.8 });
  for (const fraction of [0.72, 0.9]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(3, 3.1, height * 0.08, 12),
      bandMaterial,
    );
    band.position.y = height * fraction;
    stack.add(band);
  }
  return stack;
}

/** A long shed with a sawtooth roof, like the ones lining the original arena. */
function buildFactory(): THREE.Group {
  const [width, wallHeight, depth, teeth] = [48, 13, 20, 4];
  const factory = new THREE.Group();

  const walls = new THREE.Mesh(
    new THREE.BoxGeometry(width, wallHeight, depth),
    new THREE.MeshStandardMaterial({ color: 0xd3d6da, roughness: 0.9 }),
  );
  walls.position.y = wallHeight / 2;
  factory.add(walls);

  const toothWidth = width / teeth;
  const profile = new THREE.Shape().moveTo(0, 0).lineTo(toothWidth, 0).lineTo(0, 7).closePath();
  const toothGeometry = new THREE.ExtrudeGeometry(profile, { depth, bevelEnabled: false });
  const roof = new THREE.MeshStandardMaterial({ color: FACTORY_ROOF, roughness: 0.8 });
  for (let index = 0; index < teeth; index++) {
    const tooth = new THREE.Mesh(toothGeometry, roof);
    tooth.position.set(-width / 2 + index * toothWidth, wallHeight, -depth / 2);
    factory.add(tooth);
  }

  const door = new THREE.Mesh(
    new THREE.BoxGeometry(8, 7, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x30353d, roughness: 0.8 }),
  );
  door.position.set(-width * 0.2, 3.5, depth / 2);
  factory.add(door);
  return factory;
}
