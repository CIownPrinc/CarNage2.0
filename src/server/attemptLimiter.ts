/**
 * Counts failures per visitor over a sliding window, to slow down guessing. Used to stop anyone
 * hunting for private rooms by trying code after code.
 */
export class AttemptLimiter {
  private readonly failuresByKey = new Map<string, number[]>();

  constructor(
    private readonly maxFailures: number,
    private readonly windowMilliseconds: number,
    private readonly now: () => number = Date.now,
  ) {}

  recordFailure(key: string): void {
    this.failuresByKey.set(key, [...this.recentFailures(key), this.now()]);
  }

  /** Whether `key` has failed too often lately to be allowed another try. */
  isBlocked(key: string): boolean {
    return this.recentFailures(key).length >= this.maxFailures;
  }

  /** Forgets visitors whose failures have all expired, so the record cannot grow without end. */
  prune(): void {
    for (const key of this.failuresByKey.keys()) {
      if (this.recentFailures(key).length === 0) this.failuresByKey.delete(key);
    }
  }

  private recentFailures(key: string): number[] {
    const cutoff = this.now() - this.windowMilliseconds;
    return (this.failuresByKey.get(key) ?? []).filter((failedAt) => failedAt > cutoff);
  }
}
