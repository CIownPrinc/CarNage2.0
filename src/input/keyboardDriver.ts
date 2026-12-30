import { clamp } from '../shared/geometry';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import type { DriveControls } from '../vehicles/driveControls';

const FORWARD_KEYS = ['KeyW', 'ArrowUp'];
const REVERSE_KEYS = ['KeyS', 'ArrowDown'];
const LEFT_KEYS = ['KeyA', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyD', 'ArrowRight'];
const BOOST_KEYS = ['ShiftLeft', 'ShiftRight', 'Space'];
const HANDBRAKE_KEYS = ['KeyC'];
const DRIVING_KEYS = new Set([
  ...FORWARD_KEYS,
  ...REVERSE_KEYS,
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...BOOST_KEYS,
  ...HANDBRAKE_KEYS,
]);

/** How fast the steering swings toward a held key, in full locks per second. */
const STEER_IN_RATE = 4.5;
/** How fast it returns to centre once the key is released. */
const STEER_OUT_RATE = 7;

/** Turns held keys into drive controls, easing the steering so taps make small corrections. */
export class KeyboardDriver {
  private readonly heldKeys = new Set<string>();
  private steer = 0;

  constructor(target: Pick<Window, 'addEventListener'>) {
    target.addEventListener('keydown', (event) => {
      // Typing a name or a room code must not drive the car, or lose its W, A, S, D and spaces.
      if (event.target instanceof HTMLInputElement) return;
      if (!DRIVING_KEYS.has(event.code)) return;
      if (event.code === 'Space' && event.target instanceof HTMLButtonElement) return;
      this.heldKeys.add(event.code);
      // Driving keys must not scroll the page.
      event.preventDefault();
    });
    target.addEventListener('keyup', (event) => this.heldKeys.delete(event.code));
    target.addEventListener('blur', () => {
      this.heldKeys.clear();
    });
  }

  /** Call once per simulation step. */
  controls(): DriveControls {
    const wantedSteer = this.axis(RIGHT_KEYS, LEFT_KEYS);
    const isReturning = wantedSteer === 0 || Math.sign(wantedSteer) !== Math.sign(this.steer);
    const reach = (isReturning ? STEER_OUT_RATE : STEER_IN_RATE) * FIXED_TIMESTEP_SECONDS;
    this.steer += clamp(wantedSteer - this.steer, -reach, reach);

    const handbrake = this.isHeld(HANDBRAKE_KEYS);
    return {
      throttle: this.axis(FORWARD_KEYS, REVERSE_KEYS),
      steer: this.steer,
      boost: !handbrake && this.isHeld(BOOST_KEYS),
      ...(handbrake ? { handbrake } : {}),
    };
  }

  private axis(positiveKeys: readonly string[], negativeKeys: readonly string[]): number {
    return Number(this.isHeld(positiveKeys)) - Number(this.isHeld(negativeKeys));
  }

  private isHeld(keys: readonly string[]): boolean {
    return keys.some((key) => this.heldKeys.has(key));
  }
}
