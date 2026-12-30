import * as THREE from 'three';
import { seededRandom } from '../shared/random';
import type { Daylight } from './dayCycle';

const DOME_RADIUS = 700;
const STAR_COUNT = 500;
const STAR_DISTANCE = 600;
const STAR_SEED = 42;

const VERTEX_SHADER = `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  uniform vec3 topColor;
  uniform vec3 horizonColor;
  uniform vec3 sunColor;
  uniform vec3 towardSun;
  uniform float daylightStrength;
  varying vec3 vDirection;
  void main() {
    vec3 direction = normalize(vDirection);
    float height = pow(clamp(direction.y, 0.0, 1.0), 0.43);
    float sun = max(dot(direction, towardSun), 0.0);
    vec3 base = mix(horizonColor, topColor, height);
    vec3 glow = sunColor * (0.20 * pow(sun, 7.0) + 0.75 * pow(sun, 760.0));
    gl_FragColor = vec4(base + daylightStrength * glow, 1.0);
    #include <colorspace_fragment>
  }
`;

/** A gradient dome and a field of stars that stay centred on the camera. */
export class Sky {
  readonly root = new THREE.Group();
  private readonly topColor = new THREE.Color();
  private readonly horizonColor = new THREE.Color();
  private readonly sunColor = new THREE.Color();
  private readonly towardSun = new THREE.Vector3();
  private readonly daylightStrength = { value: 0 };
  private readonly stars: THREE.PointsMaterial;

  constructor() {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(DOME_RADIUS, 24, 16),
      new THREE.ShaderMaterial({
        uniforms: {
          topColor: { value: this.topColor },
          horizonColor: { value: this.horizonColor },
          sunColor: { value: this.sunColor },
          towardSun: { value: this.towardSun },
          daylightStrength: this.daylightStrength,
        },
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );

    this.stars = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.root.add(dome, new THREE.Points(starGeometry(), this.stars));
    this.root.renderOrder = -1;
  }

  show(daylight: Daylight, cameraPosition: THREE.Vector3): void {
    this.topColor.setHex(daylight.skyTop);
    this.horizonColor.setHex(daylight.skyHorizon);
    this.sunColor.setHex(daylight.sunColor);
    this.towardSun.set(...daylight.towardSun);
    this.daylightStrength.value = 1 - daylight.darkness;
    this.stars.opacity = Math.max(0, daylight.darkness - 0.4) / 0.6;
    this.root.position.copy(cameraPosition);
  }
}

function starGeometry(): THREE.BufferGeometry {
  const random = seededRandom(STAR_SEED);
  const positions: number[] = [];
  for (let index = 0; index < STAR_COUNT; index++) {
    const azimuth = random() * Math.PI * 2;
    const elevation = Math.asin(0.08 + random() * 0.92);
    positions.push(
      Math.cos(azimuth) * Math.cos(elevation) * STAR_DISTANCE,
      Math.sin(elevation) * STAR_DISTANCE,
      Math.sin(azimuth) * Math.cos(elevation) * STAR_DISTANCE,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}
