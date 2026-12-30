export interface HandlingPreset {
  readonly steeringAtRest: number;
  readonly steeringAtSpeed: number;
  readonly frontGrip: number;
  readonly rearGrip: number;
  readonly compression: number;
  readonly rebound: number;
  readonly coastDeceleration: number;
  readonly directionChangeDeceleration: number;
  readonly slideRearGrip: number;
  readonly handbrakeDeceleration: number;
}

export const HANDLING_PRESETS = {
  classic: {
    steeringAtRest: 0.5,
    steeringAtSpeed: 0.16,
    frontGrip: 2.6,
    rearGrip: 2.2,
    compression: 4.4,
    rebound: 2.6,
    coastDeceleration: 4,
    directionChangeDeceleration: 0,
    slideRearGrip: 2.2,
    handbrakeDeceleration: 0,
  },
  arcade: {
    steeringAtRest: 0.58,
    steeringAtSpeed: 0.14,
    frontGrip: 2.8,
    rearGrip: 2.35,
    compression: 4.8,
    rebound: 3.2,
    coastDeceleration: 3,
    directionChangeDeceleration: 17,
    slideRearGrip: 0.75,
    handbrakeDeceleration: 6,
  },
} as const satisfies Record<string, HandlingPreset>;

export const DEFAULT_HANDLING = HANDLING_PRESETS.arcade;

export function handlingPreset(name: string | null): HandlingPreset {
  return name === 'classic' ? HANDLING_PRESETS.classic : DEFAULT_HANDLING;
}
