import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { pillarBox } from '../arena/staticBoxes';
import { CameraOcclusion } from './cameraOcclusion';

describe('chase-camera occlusion', () => {
  const obstruction = new CameraOcclusion([pillarBox(0, -4, 0, [2, 4, 2], 'concrete')]);
  const anchor = new Vector3(0, 2, 0);

  it('pulls in front of the wall between the car and the requested camera position', () => {
    const seat = new Vector3(0, 2, -10);
    obstruction.clip(anchor, seat);
    expect(seat.z).toBeCloseTo(-2.52);
  });

  it('leaves clear sightlines and ignores geometry past the camera', () => {
    for (const seat of [new Vector3(8, 2, -10), new Vector3(0, 2, -2)]) {
      const original = seat.clone();
      obstruction.clip(anchor, seat);
      expect(seat).toEqual(original);
    }
  });
});
