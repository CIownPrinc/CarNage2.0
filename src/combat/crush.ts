import type { PlanarPoint } from '../shared/geometry';
import { planarDistance } from '../shared/geometry';
import type { VehicleSpec } from '../vehicles/vehicleCatalog';

export interface VehiclePose {
  readonly spec: VehicleSpec;
  readonly position: PlanarPoint;
  readonly height: number;
}

/** How much of the two vehicles' combined half-lengths still counts as being on top. */
const FOOTPRINT_OVERLAP_FRACTION = 0.6;
/** How far above the lower vehicle, as a fraction of its height, the upper one must ride. */
const RIDE_HEIGHT_FRACTION = 0.6;

/** One vehicle crushes another by sitting on top of it. */
export function isCrushing(upper: VehiclePose, lower: VehiclePose): boolean {
  const reach =
    ((upper.spec.handling.length + lower.spec.handling.length) / 2) * FOOTPRINT_OVERLAP_FRACTION;
  const isOverlapping = planarDistance(upper.position, lower.position) < reach;
  const isAbove = upper.height - lower.height > lower.spec.handling.height * RIDE_HEIGHT_FRACTION;
  return isOverlapping && isAbove;
}
