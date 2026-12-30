import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import type { DriveControls } from '../vehicles/driveControls';
import type { BotTerrain, BotView } from './botBrain';
import { decideControls } from './botBrain';

const STALLED_SPEED = 1;
const STALLED_SECONDS_BEFORE_BACKING_UP = 0.7;
const BACKING_UP_SECONDS = 1;

/**
 * Wraps the stateless bot brain with the one thing that needs memory: getting unstuck. A bot that
 * has stopped against a wall, or bumper-to-bumper with a rival, backs off and takes another run.
 */
export class BotDriver {
  private secondsStalled = 0;
  private secondsOfBackingUpLeft = 0;
  private backingUpSteer = 0;

  /** Call once per simulation step. */
  controls(view: BotView, terrain: BotTerrain): DriveControls {
    if (this.secondsOfBackingUpLeft > 0) {
      this.secondsOfBackingUpLeft -= FIXED_TIMESTEP_SECONDS;
      return { throttle: -1, steer: this.backingUpSteer, boost: false };
    }

    const wanted = decideControls(view, terrain);
    const isStalled = wanted.throttle > 0 && Math.abs(view.speed) < STALLED_SPEED;
    this.secondsStalled = isStalled ? this.secondsStalled + FIXED_TIMESTEP_SECONDS : 0;
    if (this.secondsStalled > STALLED_SECONDS_BEFORE_BACKING_UP) {
      this.secondsStalled = 0;
      this.secondsOfBackingUpLeft = BACKING_UP_SECONDS;
      // Backing up while steering the other way swings the nose toward where it wanted to go.
      this.backingUpSteer = -Math.sign(wanted.steer);
    }
    return wanted;
  }
}
