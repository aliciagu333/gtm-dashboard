/**
 * The shared pacer (AGENTS §1, bugs AI-18/AI-71). It keeps every agent's model calls under
 * two limits at once: no more than ceil(rpm/60) starts in any one-second window (per-minute
 * rate), and no more than `concurrency` calls in flight at a time. All time comes from the
 * injected clock so tests stay deterministic; sleeping is injected too.
 */
export interface PacerDeps {
  rpm: number;
  concurrency: number;
  nowMs: () => number;
  sleep: (ms: number) => Promise<void>;
}

export class Pacer {
  private readonly maxPerSecond: number;
  private readonly intervalMs: number;
  private nextSlotMs = 0;
  private running = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly deps: PacerDeps) {
    this.maxPerSecond = Math.max(1, Math.ceil(deps.rpm / 60));
    // Space starts evenly across the second so no 1s window can hold more than maxPerSecond.
    this.intervalMs = 1000 / this.maxPerSecond;
  }

  /** Calls currently executing (never exceeds concurrency). */
  inFlight(): number {
    return this.running;
  }

  /** Reserve the next evenly-spaced start slot and wait until it is due. */
  private async acquireRate(): Promise<void> {
    const now = this.deps.nowMs();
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
