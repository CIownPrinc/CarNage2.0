import { clamp } from '../shared/geometry';
import { NITRO_TOP_SPEED_BOOST } from '../vehicles/nitro';
import type { VehicleSpec } from '../vehicles/vehicleCatalog';

/** Below this closing speed a bumper touch is a nudge, not a hit. Metres per second. */
export const MIN_DAMAGING_IMPACT_SPEED = 3;

/** Only a forward-moving rammer can score. Glancing contact is limited by its normal approach. */
export function ramImpactSpeed(
  attackerForwardSpeed: number,
  forwardClosingSpeed: number,
  contactClosingSpeed: number,
): number {
  if (attackerForwardSpeed < MIN_DAMAGING_IMPACT_SPEED) return 0;
  return Math.max(0, Math.min(forwardClosingSpeed, contactClosingSpeed));
}

/**
 * A bumper deals its full damage at the attacker's top speed and proportionally less when slower.
 * Nitro and head-on closing speeds can push a hit past that, up to the nitro top-speed boost.
 * The exact scaling of the original is unknown; this follows its "bigger and faster hits harder" rule.
 */
export function bumperDamage(attacker: VehicleSpec, impactSpeed: number): number {
  if (impactSpeed < MIN_DAMAGING_IMPACT_SPEED) return 0;
  return attacker.bumperDamage * clamp(impactSpeed / attacker.maxSpeed, 0, NITRO_TOP_SPEED_BOOST);
}

export function crushDamage(attacker: VehicleSpec, seconds: number): number {
  return attacker.crushDamagePerSecond * seconds;
}

export function healthAfterDamage(health: number, damage: number): number {
  return Math.max(0, health - damage);
}
