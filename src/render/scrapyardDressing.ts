import * as THREE from 'three';

const STEEL = 0x344954;
const PAINT = 0xd48731;
const RUST = 0x8b5742;
const CONCRETE = 0x61696b;
const TARP = 0x3c5a58;
const STEEL_DARK = 0x202d35;
const AMBER = 0xffb15e;
const UP = new THREE.Vector3(0, 1, 0);

interface Part {
  readonly finish: number;
  readonly position: THREE.Vector3;
  readonly size: THREE.Vector3;
  readonly rotation: THREE.Quaternion;
}

/** Non-colliding perimeter structures outside the contact fence. */
export function buildScrapyardDressing() {
  const parts: Part[] = [];
  const group = new THREE.Group();
  const rear = 111;
  const left = -52;
  const right = 48;
  const craneHeight = 30;

  function box(
    finish: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ): void {
    parts.push({
      finish,
      position: new THREE.Vector3(x, y, z),
      size: new THREE.Vector3(w, h, d),
      rotation: new THREE.Quaternion(),
    });
  }

  function beam(
    finish: number,
    x: number,
    y: number,
    z: number,
    endX: number,
    endY: number,
    endZ: number,
    width: number,
  ): void {
    const direction = new THREE.Vector3(endX - x, endY - y, endZ - z);
    parts.push({
      finish,
      position: new THREE.Vector3(x + direction.x / 2, y + direction.y / 2, z + direction.z / 2),
      size: new THREE.Vector3(width, direction.length(), width),
      rotation: new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize()),
    });
  }

  for (const x of [left, right]) {
    box(CONCRETE, x, 1.4, rear, 11, 2.8, 11);
    for (const side of [-1, 1]) {
      beam(PAINT, x + side * 4.1, 2.5, rear - 4, x, craneHeight, rear - 4, 1.2);
      beam(PAINT, x + side * 4.1, 2.5, rear + 4, x, craneHeight, rear + 4, 1.2);
    }
    for (let y = 8; y < craneHeight; y += 8) {
      box(STEEL_DARK, x, y, rear, 6, 0.6, 8.5);
      beam(STEEL, x, y, rear - 4, x, y + 8, rear + 4, 0.45);
    }
  }
  for (const z of [rear - 4, rear + 4]) {
    beam(PAINT, left - 5, craneHeight, z, right + 5, craneHeight, z, 1.25);
    beam(STEEL, left, craneHeight + 7, z, right, craneHeight + 7, z, 0.9);
    for (let x = left; x < right; x += 10) {
      beam(STEEL, x, craneHeight, z, x + 5, craneHeight + 7, z, 0.55);
      beam(STEEL, x + 5, craneHeight + 7, z, x + 10, craneHeight, z, 0.55);
    }
  }

  for (const x of [-76, -61, -45, 44, 59, 76]) {
    const height = x % 3 === 0 ? 9 : 5.6;
    for (let y = 1.6; y < height; y += 2.9) {
      box(x < 0 ? TARP : RUST, x, y, 98, 13.5, 2.8, 4.3);
      box(STEEL_DARK, x, y + 1.4, 98, 13.6, 0.16, 4.4);
      for (let offset = -5.8; offset < 6; offset += 1.1) {
        box(x < 0 ? STEEL : 0xa76e54, x + offset, y, 95.82, 0.12, 2.65, 0.16);
      }
    }
  }

  for (const x of [-106, 103]) {
    for (const z of [-70, -25, 24, 69]) {
      const height = 13.5;
      box(CONCRETE, x, 1, z, 4, 2, 4);
      beam(STEEL, x, 0, z, x, height, z, 0.72);
      const arm = Math.sign(-x) * 3.5;
      beam(STEEL, x, height, z, x + arm, height, z, 0.35);
      box(AMBER, x + arm, height - 0.36, z, 2.7, 0.24, 0.65);
    }
  }

  // Layers of workshops and refinery silhouettes keep distinct corners recognizable.
  for (const [x, z, width, depth, height] of [
    [-112, -54, 30, 25, 13],
    [-113, 17, 34, 31, 17],
    [38, -116, 62, 26, 18],
    [-43, -113, 44, 24, 13],
    [123, 21, 36, 54, 18],
    [124, 72, 34, 22, 11],
    [-52, 139, 68, 34, 17],
    [76, 145, 46, 24, 13],
  ] as const) {
    box(CONCRETE, x, height / 2, z, width, height, depth);
    box(STEEL_DARK, x, height + 0.1, z, width + 1.7, 0.7, depth + 1.7);
    const facesArenaOnZ = Math.abs(z) > Math.abs(x);
    const face = Math.sign(facesArenaOnZ ? z : x);
    for (
      let offset = -(facesArenaOnZ ? width : depth) / 2 + 3;
      offset < (facesArenaOnZ ? width : depth) / 2 - 1.5;
      offset += 4
    ) {
      if (facesArenaOnZ) {
        box(STEEL, x + offset, height / 2, z - face * (depth / 2 + 0.08), 0.3, height, 0.22);
        box(0x647c81, x + offset + 1, height * 0.7, z - face * (depth / 2 + 0.12), 1.4, 2.9, 0.15);
      } else {
        box(STEEL, x - face * (width / 2 + 0.08), height / 2, z + offset, 0.22, height, 0.3);
        box(0x647c81, x - face * (width / 2 + 0.12), height * 0.7, z + offset + 1, 0.15, 2.9, 1.4);
      }
    }
  }

  for (const x of [-151, -134, -117, 94, 115, 136]) {
    const height = 30 + (Math.abs(x) % 13) * 1.6;
    box(STEEL_DARK, x, height / 2, -145, 4.4, height, 4.4);
    box(RUST, x, height - 5, -145, 4.7, 2, 4.7);
    box(STEEL_DARK, x, height, -145, 5.3, 1, 5.3);
  }

  // Pipe bridge on the refinery side.
  for (const z of [-73, -48, -23, 2]) {
    box(CONCRETE, 105, 1.2, z, 6, 2.4, 5.8);
    box(STEEL, 105, 10.2, z, 1.3, 19.0, 1.3);
    box(PAINT, 105, 19.4, z, 5.7, 1.5, 2.8);
    beam(STEEL, 102.3, 19.2, z, 105, 15.4, z, 0.55);
  }
  for (const x of [103.3, 106.7]) {
    box(RUST, x, 20.3, -35.5, 1.5, 1.5, 89);
    box(STEEL_DARK, x, 20.3, -72, 1.9, 1.9, 0.55);
    box(STEEL_DARK, x, 20.3, -35, 1.9, 1.9, 0.55);
  }

  const geometry = new THREE.BoxGeometry();
  const matrix = new THREE.Matrix4();
  for (const finish of new Set(parts.map((part) => part.finish))) {
    const batch = parts.filter((part) => part.finish === finish);
    const material = new THREE.MeshStandardMaterial({
      color: finish,
      roughness: finish === PAINT ? 0.6 : 0.82,
      metalness: finish === CONCRETE ? 0 : 0.3,
      emissive: finish === AMBER ? AMBER : 0,
      emissiveIntensity: 0.75,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, batch.length);
    for (const [index, part] of batch.entries()) {
      matrix.compose(part.position, part.rotation, part.size);
      mesh.setMatrixAt(index, matrix);
    }
    group.add(mesh);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const sign = canvas.getContext('2d');
  if (sign) {
    sign.fillStyle = '#1f3039';
    sign.fillRect(0, 0, 512, 128);
    sign.fillStyle = '#d88d45';
    sign.fillRect(0, 110, 512, 18);
    sign.font = 'bold 71px Arial';
    sign.fillStyle = '#e3dbc6';
    sign.textAlign = 'center';
    sign.fillText('SCRAP YARD', 256, 87);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(29, 7.25),
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8 }),
    );
    label.position.set(-2, craneHeight + 3.6, rear - 4.7);
    label.rotation.y = Math.PI;
    group.add(label);
  }

  const cable = new THREE.Group();
  const pulley = new THREE.Mesh(
    new THREE.BoxGeometry(2.9, 1.5, 5.2),
    new THREE.MeshStandardMaterial({ color: PAINT, metalness: 0.3, roughness: 0.58 }),
  );
  const hangingLine = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 13.5, 8),
    new THREE.MeshStandardMaterial({ color: STEEL_DARK, metalness: 0.6, roughness: 0.55 }),
  );
  hangingLine.position.y = -7;
  const magnet = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 0.6, 20), pulley.material);
  magnet.position.y = -13.8;
  cable.add(pulley, hangingLine, magnet);
  cable.position.set(0, craneHeight - 0.8, rear - 1.8);
  group.add(cable);

  return {
    root: group,
    animate(seconds: number): void {
      cable.position.x = Math.sin(seconds * 0.16) * 28;
      cable.rotation.z = Math.cos(seconds * 0.16) * 0.025;
    },
  };
}
