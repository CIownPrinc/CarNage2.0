import { Box3, Quaternion, Ray, Vector3 } from 'three';
import type { StaticBox } from '../arena/staticBoxes';

const CAMERA_RADIUS = 0.3;
const SURFACE_GAP = 0.18;

/** Clips the camera's sightline against the same oriented boxes used by the arena. */
export class CameraOcclusion {
  private readonly obstacles: readonly {
    center: Vector3;
    inverseRotation: Quaternion;
    bounds: Box3;
  }[];
  private readonly ray = new Ray();
  private readonly direction = new Vector3();
  private readonly intersection = new Vector3();

  constructor(boxes: readonly StaticBox[]) {
    this.obstacles = boxes.map(({ center, halfExtents, quaternion }) => {
      const size = new Vector3(...halfExtents).addScalar(CAMERA_RADIUS);
      return {
        center: new Vector3(...center),
        inverseRotation: new Quaternion(...quaternion).invert(),
        bounds: new Box3(size.clone().negate(), size),
      };
    });
  }

  clip(anchor: Vector3, seat: Vector3): void {
    this.direction.subVectors(seat, anchor);
    const distance = this.direction.length();
    if (distance === 0) return;
    this.direction.divideScalar(distance);
    let nearest = distance;
    for (const { center, inverseRotation, bounds } of this.obstacles) {
      this.ray.origin.subVectors(anchor, center).applyQuaternion(inverseRotation);
      if (bounds.containsPoint(this.ray.origin)) continue;
      this.ray.direction.copy(this.direction).applyQuaternion(inverseRotation);
      if (!this.ray.intersectBox(bounds, this.intersection)) continue;
      nearest = Math.min(nearest, this.ray.origin.distanceTo(this.intersection));
    }
    if (nearest < distance) {
      seat.copy(anchor).addScaledVector(this.direction, Math.max(0, nearest - SURFACE_GAP));
    }
  }
}
