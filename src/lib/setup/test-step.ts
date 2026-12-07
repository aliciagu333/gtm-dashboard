/**
 * A test-registered fake step 3 (D167). Until BP-04b registers the real step 3 ("Where you
 * are", order 30), the tests that need a later step (resume at step 3, Back from step 3) use
 * this one. It is registered only by tests and by the e2e config (never in normal use), and
 * only when no prompt has registered a step at order 30, so the real step always wins.
 */
import type { SetupStepRegistry } from "../contracts/setup-steps";

export const TEST_STEP3 = { id: "test_step3", order: 30 } as const;

/** Registers the fake step 3 unless order 30 is taken; true when it was registered. */
export function registerTestStep3(registry: SetupStepRegistry): boolean {
  if (registry.steps().some((s) => s.order === TEST_STEP3.order)) return false;
  registry.register({ id: TEST_STEP3.id, order: TEST_STEP3.order, home: "test", isDone: async () => false });
  return true;
}
