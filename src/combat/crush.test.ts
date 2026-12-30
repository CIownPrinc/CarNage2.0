import { describe, expect, it } from 'vitest';
import { vehicleSpec } from '../vehicles/vehicleCatalog';
import type { VehiclePose } from './crush';
import { isCrushing } from './crush';

function pose(kind: 'tank' | 'beetle', x: number, height: number): VehiclePose {
  return { spec: vehicleSpec(kind), position: { x, z: 0 }, height };
}

describe('isCrushing', () => {
  it('is true when one vehicle sits on top of another', () => {
    expect(isCrushing(pose('tank', 0.5, 2.4), pose('beetle', 0, 0.8))).toBe(true);
  });

  it('is false for vehicles side by side at the same height', () => {
    expect(isCrushing(pose('tank', 0.5, 0.9), pose('beetle', 0, 0.8))).toBe(false);
  });

  it('is false when the upper vehicle is far away horizontally', () => {
    expect(isCrushing(pose('tank', 12, 2.4), pose('beetle', 0, 0.8))).toBe(false);
  });

  it('is false for the vehicle underneath', () => {
    expect(isCrushing(pose('beetle', 0, 0.8), pose('tank', 0.5, 2.4))).toBe(false);
  });
});
