// Contract CT-1/setup-steps (D184): the setup wizard's step registry that BP-04a builds at
// src/lib/setup/registry.ts. Later prompts add their steps without rewriting the wizard:
// BP-04b (stage, sales cycle, time and pace), BP-05a (step 0), BP-11 (inbox, sending health,
// legal), BP-16 (booking link). Setup resumes at the first unfinished step, worked out from
// saved data (no progress table); every step is idempotent (UI-91) and saves through the
// action wrapper. The real module exports a factory that makes an empty registry (so the
// conformance suite can use a fresh one); the app's own instance registers the real steps.

export interface SetupStepContext {
  /** The workspace being set up. */
  ws: string;
}

export interface SetupStepDef {
  /** Stable id, unique across the registry (e.g. "company", "stage", "step0", "inbox"). */
  id: string;
  /** Position in SCREENS_SPEC §2 order; the wizard shows steps in ascending order. */
  order: number;
  /** The prompt that registered the step, e.g. "BP-04b". */
  home: string;
  /** Read-only and idempotent: true once the step's answers are saved. */
  isDone(ctx: SetupStepContext): Promise<boolean>;
}

export interface SetupStepRegistry {
  /** Adds a step; refuses a second step with the same id or the same order. */
  register(step: SetupStepDef): void;
  /** Every registered step, sorted by order. */
  steps(): readonly SetupStepDef[];
  /** The first step (by order) that is not done, or null when setup is complete. */
  resumeAt(ctx: SetupStepContext): Promise<SetupStepDef | null>;
}
