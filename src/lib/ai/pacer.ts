/**
 * The shared pacer (AGENTS §1, bugs AI-17/AI-18/AI-71). It keeps every agent's model calls under
 * two limits at once: starts are spaced evenly at 60,000/rpm ms (so no one-minute window holds
 * more than rpm starts, and no one-second window more than ceil(rpm/60)), and no more than
 * `concurrency` calls are in flight at a time. The first start can be jittered so a batch that
 * restarts never fires in lockstep (AI-17). All time comes from the injected clock so tests
 * stay deterministic; sleeping and randomness are injected too.
 */
export interface PacerDeps {
  rpm: number;
  concurrency: number;
  nowMs: () => number;
  sleep: (ms: number) => Promise<void>;
  /** Up to this many ms of random delay before the first start (AI-17). Default 0. */
  jitterMs?: number;
  random?: () => number;
}

export class Pacer {
  private readonly intervalMs: number;
  private nextSlotMs = 0;
  private started = false;
  private running = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly deps: PacerDeps) {
    // Even spacing at the per-minute rate. (AI-17: the old 1000/ceil(rpm/60) spacing allowed 60
    // starts a minute for any rpm under 60.) For rpm >= 60 this equals the per-second spacing.
    this.intervalMs = 60_000 / Math.max(1, deps.rpm);
  }

  /** Calls currently executing (never exceeds concurrency). */
  inFlight(): number {
    return this.running;
  }

  /** Reserve the next evenly-spaced start slot and wait until it is due. */
  private async acquireRate(): Promise<void> {
    const now = this.deps.nowMs();
    if (!this.started) {
      this.started = true;
      const jitter = this.deps.jitterMs ? Math.floor((this.deps.random ?? Math.random)() * this.deps.jitterMs) + 1 : 0;
      this.nextSlotMs = now + jitter;
    }
    const earliest = Math.max(now, this.nextSlotMs);
    this.nextSlotMs = earliest + this.intervalMs;
    const wait = earliest - now;
    if (wait > 0) await this.deps.sleep(wait);
  }

  /** Wait for a concurrency slot; the slot is handed directly from a finishing call. */
  private acquireSlot(): Promise<void> {
    if (this.running < this.deps.concurrency) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) next(); // hand the slot over; running stays the same
    else this.running--;
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquireRate();
    await this.acquireSlot();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}
