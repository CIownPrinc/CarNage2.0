import { describe, expect, it } from 'vitest';
import { worldSnapshot } from '../net/protocol';
import { DEFAULT_HANDLING } from '../vehicles/handlingPreset';
import { PracticeFeed } from './practiceFeed';

describe('practice yard', () => {
  it('deploys immediately and restores the same start after driving', () => {
    const yard = new PracticeFeed('Driver', DEFAULT_HANDLING, false);
    const startingState = yard.latest();
    expect(startingState.contestants).toHaveLength(1);
    expect(startingState.contestants[0]?.vehicle).toBeTruthy();
    for (let step = 0; step < 120; step++) yard.tick({ throttle: 1, steer: 0, boost: false });
    expect(yard.latest().contestants).not.toEqual(startingState.contestants);
    yard.restart();
    expect(yard.latest()).toEqual(startingState);
  });

  it('offers a collision setup using the live match snapshot format', () => {
    const yard = new PracticeFeed('Driver', DEFAULT_HANDLING, true);
    expect(worldSnapshot.safeParse(yard.latest()).success).toBe(true);
    expect(yard.latest().contestants).toHaveLength(2);
  });

  it('lets a driver evaluate a second vehicle without playing matches to earn coins', () => {
    const yard = new PracticeFeed('Driver', DEFAULT_HANDLING, false, 'sportsCar');
    expect(yard.latest().contestants[0]).toMatchObject({
      coins: 0,
      vehicle: { kind: 'sportsCar' },
    });
    yard.restart();
    expect(yard.latest().contestants[0]?.vehicle?.kind).toBe('sportsCar');
  });
});
