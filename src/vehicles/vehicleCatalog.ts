/** Ordered as the original shop grid. */
export const VEHICLE_KINDS = ['beetle', 'minibus', 'pickup', 'sportsCar', 'truck', 'tank'] as const;

export type VehicleKind = (typeof VEHICLE_KINDS)[number];

export interface VehicleSpec {
  readonly kind: VehicleKind;
  readonly displayName: string;
  readonly cost: number;
  readonly health: number;
  /** Metres per second. */
  readonly maxSpeed: number;
  readonly bumperDamage: number;
  readonly crushDamagePerSecond: number;
  readonly killReward: number;
  readonly healthbarSegments: number;
  readonly handling: VehicleHandling;
  readonly paint: VehiclePaint;
}

/** Physical tuning. Not from the original game: chosen so each vehicle feels like its stats. */
export interface VehicleHandling {
  readonly width: number;
  readonly height: number;
  readonly length: number;
  readonly mass: number;
  readonly wheelRadius: number;
  /** Metres per second squared at full throttle. */
  readonly acceleration: number;
}

export interface VehiclePaint {
  readonly body: number;
  readonly trim: number;
}

/** Combat and economy numbers are the original Vehikill.io client values. */
const CATALOG: Readonly<Record<VehicleKind, VehicleSpec>> = {
  beetle: {
    kind: 'beetle',
    displayName: 'Beetle',
    cost: 0,
    health: 55,
    maxSpeed: 25,
    bumperDamage: 50,
    crushDamagePerSecond: 60,
    killReward: 60,
    healthbarSegments: 6,
    handling: {
      width: 1.7,
      height: 1.2,
      length: 3.6,
      mass: 600,
      wheelRadius: 0.4,
      acceleration: 14,
    },
    paint: { body: 0x7fa15a, trim: 0xe9e4d4 },
  },
  minibus: {
    kind: 'minibus',
    displayName: 'Minibus',
    cost: 225,
    health: 140,
    maxSpeed: 25,
    bumperDamage: 90,
    crushDamagePerSecond: 90,
    killReward: 120,
    healthbarSegments: 14,
    handling: {
      width: 2.0,
      height: 1.9,
      length: 4.6,
      mass: 1100,
      wheelRadius: 0.42,
      acceleration: 11,
    },
    paint: { body: 0x3fb7a6, trim: 0xf2efe6 },
  },
  pickup: {
    kind: 'pickup',
    displayName: 'Pickup',
    cost: 150,
    health: 120,
    maxSpeed: 20,
    bumperDamage: 80,
    crushDamagePerSecond: 80,
    killReward: 90,
    healthbarSegments: 12,
    handling: {
      width: 2.0,
      height: 1.3,
      length: 4.9,
      mass: 1000,
      wheelRadius: 0.46,
      acceleration: 11,
    },
    paint: { body: 0x2f7d57, trim: 0x1d2a26 },
  },
  sportsCar: {
    kind: 'sportsCar',
    displayName: 'Sportscar',
    cost: 500,
    health: 70,
    maxSpeed: 35,
    bumperDamage: 80,
    crushDamagePerSecond: 60,
    killReward: 200,
    healthbarSegments: 7,
    handling: {
      width: 1.9,
      height: 0.95,
      length: 4.3,
      mass: 750,
      wheelRadius: 0.38,
      acceleration: 19,
    },
    paint: { body: 0xf4f4f6, trim: 0x2740a8 },
  },
  truck: {
    kind: 'truck',
    displayName: 'Truck',
    cost: 1750,
    health: 450,
    maxSpeed: 25,
    bumperDamage: 180,
    crushDamagePerSecond: 180,
    killReward: 400,
    healthbarSegments: 20,
    handling: {
      width: 2.6,
      height: 2.2,
      length: 6.4,
      mass: 2600,
      wheelRadius: 0.62,
      acceleration: 10,
    },
    paint: { body: 0x244b3e, trim: 0x8c4a2b },
  },
  tank: {
    kind: 'tank',
    displayName: 'Tank',
    cost: 2000,
    health: 650,
    maxSpeed: 14,
    bumperDamage: 200,
    crushDamagePerSecond: 200,
    killReward: 500,
    healthbarSegments: 20,
    handling: {
      width: 3.4,
      height: 1.6,
      length: 6.6,
      mass: 4500,
      wheelRadius: 0.6,
      acceleration: 7,
    },
    paint: { body: 0x4a4034, trim: 0x2b2620 },
  },
};

export const STARTER_VEHICLE: VehicleKind = 'beetle';

export function vehicleSpec(kind: VehicleKind): VehicleSpec {
  return CATALOG[kind];
}

export function canAfford(coins: number, kind: VehicleKind): boolean {
  return coins >= vehicleSpec(kind).cost;
}

export function priciestAffordableVehicle(coins: number): VehicleKind {
  return VEHICLE_KINDS.filter((kind) => canAfford(coins, kind)).reduce(
    (best, kind) => (vehicleSpec(kind).cost > vehicleSpec(best).cost ? kind : best),
    STARTER_VEHICLE,
  );
}
