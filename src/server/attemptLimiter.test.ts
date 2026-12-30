import { beforeEach, describe, expect, it } from 'vitest';
import { AttemptLimiter } from './attemptLimiter';

describe('AttemptLimiter', () => {
  let now: number;
  let limiter: AttemptLimiter;

  beforeEach(() => {
    now = 1_000_000;
    limiter = new AttemptLimiter(3, 60_000, () => now);
  });

  it('allows a visitor who has not failed', () => {
    expect(limiter.isBlocked('a')).toBe(false);
  });

  it('allows failures up to one short of the limit', () => {
    limiter.recordFailure('a');
    limiter.recordFailure('a');
    expect(limiter.isBlocked('a')).toBe(false);
  });

  it('blocks a visitor at the limit', () => {
    for (let count = 0; count < 3; count++) limiter.recordFailure('a');
    expect(limiter.isBlocked('a')).toBe(true);
  });

  it('counts each visitor separately', () => {
    for (let count = 0; count < 3; count++) limiter.recordFailure('a');
    expect(limiter.isBlocked('b')).toBe(false);
  });

  it('lets a visitor back in once their failures are older than the window', () => {
    for (let count = 0; count < 3; count++) limiter.recordFailure('a');
    now += 60_001;
    expect(limiter.isBlocked('a')).toBe(false);
  });

  it('keeps blocking while any qualifying failure is still inside the window', () => {
    limiter.recordFailure('a');
    now += 30_000;
    limiter.recordFailure('a');
    limiter.recordFailure('a');
    now += 29_000;
    expect(limiter.isBlocked('a')).toBe(true);
    now += 2_000;
    expect(limiter.isBlocked('a')).toBe(false);
  });

  it('still blocks correctly after pruning', () => {
    for (let count = 0; count < 3; count++) limiter.recordFailure('a');
    limiter.prune();
    expect(limiter.isBlocked('a')).toBe(true);
  });
});
