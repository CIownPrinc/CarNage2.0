import * as THREE from 'three';
import { seededRandom } from '../shared/random';

const YARD_TEXTURE_SIZE = 512;
const TIRE_WEAR_WIDTH = 128;
const TIRE_WEAR_LENGTH = 512;

const YARD_SURFACES = {
  dirt: { base: [132, 105, 80], variation: 1, compaction: 13, roughness: 233, seed: 5123 },
  asphalt: { base: [75, 77, 77], variation: 0.65, compaction: 7, roughness: 216, seed: 2107 },
} as const;

function paintCanvas(
  width: number,
  draw: (context: CanvasRenderingContext2D, width: number, height: number) => void,
  height = width,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot create a 2D canvas for textures.');
  draw(context, width, height);
  return canvas;
}

function tiling(
  canvas: HTMLCanvasElement,
  colorSpace: string = THREE.SRGBColorSpace,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace;
  texture.anisotropy = 8;
  return texture;
}

function smooth(value: number): number {
  const bounded = THREE.MathUtils.clamp(value, 0, 1);
  return bounded * bounded * (3 - 2 * bounded);
}

/** The wrapped lattice keeps all scales of detail continuous across neighbouring tiles. */
function periodicNoise(random: () => number, cells: number): (u: number, v: number) => number {
  const lattice = Float32Array.from({ length: cells * cells }, random);
  const at = (x: number, y: number): number =>
    lattice[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)] ?? 0;
  return (u, v) => {
    const x = Math.floor(u * cells);
    const y = Math.floor(v * cells);
    const across = smooth(u * cells - x);
    const along = smooth(v * cells - y);
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(x, y), at(x + 1, y), across),
      THREE.MathUtils.lerp(at(x, y + 1), at(x + 1, y + 1), across),
      along,
    );
  };
}

/** Base colour and linear relief for the benchmark ground. Red is height, green is roughness. */
export function yardSurfaceTextures(surface: keyof typeof YARD_SURFACES): {
  readonly colorMap: THREE.CanvasTexture;
  readonly reliefMap: THREE.CanvasTexture;
} {
  const { base, variation, compaction, roughness, seed } = YARD_SURFACES[surface];
  const random = seededRandom(seed);
  const patches = periodicNoise(random, 5);
  const aggregate = periodicNoise(random, 23);
  const grains = periodicNoise(random, 109);
  const pixelCount = YARD_TEXTURE_SIZE ** 2;
  const color = new Uint8ClampedArray(pixelCount * 4);
  const relief = new Uint8ClampedArray(color.length);
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    const u = (pixel % YARD_TEXTURE_SIZE) / YARD_TEXTURE_SIZE;
    const v = Math.floor(pixel / YARD_TEXTURE_SIZE) / YARD_TEXTURE_SIZE;
    const patch = patches(u, v) - 0.5;
    const grit = grains(u, v) - 0.5;
    const gravel = aggregate(u, v) - 0.5;
    const curve = Math.sin(v * 2 * Math.PI) * 0.63 + patch * 1.7;
    const tread = Math.sin((u * 8 + v * 3 + curve) * 2 * Math.PI);
    const worn = smooth((tread - 0.3) * 1.65) * smooth((patch + gravel * 0.35 + 0.16) * 2.7);
    const silt = patch * 31 + gravel * 19 + grit * 16;
    const ember = random();
    const chips = ember > 0.965 ? (ember - 0.965) * 610 : ember < 0.06 ? -12 : 0;
    const value = silt * variation + chips - worn * compaction;
    const offset = pixel * 4;
    color[offset] = base[0] + value + patch * 8;
    color[offset + 1] = base[1] + value;
    color[offset + 2] = base[2] + value - patch * 6 + worn * 3;
    color[offset + 3] = 255;
    relief[offset] = 123 + gravel * 37 + grit * 50 + chips - worn * 14;
    relief[offset + 1] = roughness + grit * 14 - worn * 29;
    relief[offset + 3] = 255;
  }
  const canvasFor = (pixels: Uint8ClampedArray<ArrayBuffer>): HTMLCanvasElement =>
    paintCanvas(YARD_TEXTURE_SIZE, (context, size) => {
      context.putImageData(new ImageData(pixels, size, size), 0, 0);
    });
  return {
    colorMap: tiling(canvasFor(color)),
    reliefMap: tiling(canvasFor(relief), THREE.NoColorSpace),
  };
}

/** A soft pair of fading tire tracks, designed for occasional world-space decal strips. */
export function yardTireWearTexture(): THREE.CanvasTexture {
  const random = seededRandom(6791);
  const wear = periodicNoise(random, 17);
  const canvas = paintCanvas(
    TIRE_WEAR_WIDTH,
    (context, width, height) => {
      const image = context.createImageData(width, height);
      for (let row = 0; row < height; row++) {
        const along = row / (height - 1);
        const fade = smooth(along * 7) * smooth((1 - along) * 7);
        const drift = Math.sin(along * 2 * Math.PI) * 0.034 + along * 0.091;
        for (let column = 0; column < width; column++) {
          const across = column / (width - 1);
          const fromTrack = Math.min(
            Math.abs(across - 0.22 - drift),
            Math.abs(across - 0.68 - drift),
          );
          const contact = smooth((0.116 - fromTrack) * 14);
          const tread = Math.sin((along * 61 + across * 2) * 2 * Math.PI) * 0.12;
          const alpha = fade * contact * (0.16 + wear(across, along) * 0.23 + tread);
          const offset = (row * width + column) * 4;
          image.data[offset] = 38;
          image.data[offset + 1] = 29;
          image.data[offset + 2] = 24;
          image.data[offset + 3] = alpha * 255;
        }
      }
      context.putImageData(image, 0, 0);
    },
    TIRE_WEAR_LENGTH,
  );
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A base colour broken up with random darker and lighter blotches. */
export function speckledTexture(base: string, speckles: readonly string[]): THREE.CanvasTexture {
  const canvas = paintCanvas(256, (context, size) => {
    context.fillStyle = base;
    context.fillRect(0, 0, size, size);
    for (let index = 0; index < 900; index++) {
      context.fillStyle = speckles[index % speckles.length] ?? base;
      context.globalAlpha = 0.08 + Math.random() * 0.2;
      const radius = 1 + Math.random() * 7;
      context.beginPath();
      context.arc(Math.random() * size, Math.random() * size, radius, 0, Math.PI * 2);
      context.fill();
    }
  });
  return tiling(canvas);
}

/** Transparent diamond mesh for the chain-link fence. */
export function chainLinkTexture(): THREE.CanvasTexture {
  const canvas = paintCanvas(64, (context, size) => {
    context.strokeStyle = '#c9ced4';
    context.lineWidth = 3;
    context.beginPath();
    for (const [fromX, fromY, toX, toY] of [
      [0, size / 2, size / 2, 0],
      [size / 2, 0, size, size / 2],
      [size, size / 2, size / 2, size],
      [size / 2, size, 0, size / 2],
    ] as const) {
      context.moveTo(fromX, fromY);
      context.lineTo(toX, toY);
    }
    context.stroke();
  });
  return tiling(canvas);
}

/** A vertical gradient for the sky, top colour first. */
export function skyTexture(stops: readonly string[]): THREE.CanvasTexture {
  const canvas = paintCanvas(256, (context, size) => {
    const gradient = context.createLinearGradient(0, 0, 0, size);
    stops.forEach((color, index) => {
      gradient.addColorStop(index / (stops.length - 1), color);
    });
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Diagonal yellow and black warning stripes for the rims of death pits. */
export function hazardStripeTexture(): THREE.CanvasTexture {
  const canvas = paintCanvas(64, (context, size) => {
    context.fillStyle = '#f4c20d';
    context.fillRect(0, 0, size, size);
    context.fillStyle = '#17171a';
    for (let offset = -size; offset < size * 2; offset += size / 2) {
      context.beginPath();
      context.moveTo(offset, 0);
      context.lineTo(offset + size / 4, 0);
      context.lineTo(offset - size * 0.75, size);
      context.lineTo(offset - size, size);
      context.closePath();
      context.fill();
    }
  });
  return tiling(canvas);
}
