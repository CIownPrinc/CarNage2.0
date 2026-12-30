import { describe, expect, it } from 'vitest';
import {
  canAfford,
  priciestAffordableVehicle,
  STARTER_VEHICLE,
  VEHICLE_KINDS,
  vehicleSpec,
} from './vehicleCatalog';

describe('vehicle catalog', () => {
  it('offers the starter vehicle for free so nobody is ever locked out', () => {
    expect(vehicleSpec(STARTER_VEHICLE).cost).toBe(0);
  });

  it('gives every vehicle positive combat stats', () => {
    for (const kind of VEHICLE_KINDS) {
      const spec = vehicleSpec(kind);
      expect(spec.health).toBeGreaterThan(0);
      expect(spec.maxSpeed).toBeGreaterThan(0);
      expect(spec.bumperDamage).toBeGreaterThan(0);
    }
  });
});

describe('canAfford', () => {
  it('accepts exactly the asking price', () => {
    expect(canAfford(150, 'pickup')).toBe(true);
  });

  it('rejects one coin short', () => {
    expect(canAfford(149, 'pickup')).toBe(false);
  });
});

describe('priciestAffordableVehicle', () => {
  it('falls back to the starter with no coins', () => {
    expect(priciestAffordableVehicle(0)).toBe(STARTER_VEHICLE);
  });

  it('picks the most expensive vehicle within budget', () => {
    expect(priciestAffordableVehicle(499)).toBe('minibus');
    expect(priciestAffordableVehicle(500)).toBe('sportsCar');
    expect(priciestAffordableVehicle(99999)).toBe('tank');
  });
});
