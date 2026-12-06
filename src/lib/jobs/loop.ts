/**
 * The agent loop guard (AGENTS §3, bug AI-65). A writer/reviewer loop can run at most
 * maxIterations times before the item is escalated to a human, and it stops early if the
 * output stops changing (the same output hash twice). This keeps a runaway loop from burning
 * the founder's own API credit.
 */
export class LoopGuard {
  private readonly max: number;
  private iterations = 0;
  private lastHash: string | null = null;
  needsHuman = false;

  constructor(opts: { maxIterations: number }) {
    this.max = opts.maxIterations;
  }

  /** Returns true if another iteration may run; false (and sets needsHuman) when it must stop. */
  next(outputHash: string): boolean {
    if (this.lastHash !== null && outputHash === this.lastHash) {
      this.needsHuman = true;
      return false;
    }
    if (this.iterations >= this.max) {
      this.needsHuman = true;
      return false;
    }
    this.iterations++;
    this.lastHash = outputHash;
    return true;
  }
}
