// BP-26 part 2 seams (D596): functions from prompts not merged yet, loaded through a path tsc does
// not follow (top-level await) so typecheck passes before they exist. Only the .post test files
// (tests/ci-exclusions.json needsProvider) import this file. Same names as tests-first d26e19e.
const load = (dir: string, file: string): Promise<any> => import(/* @vite-ignore */ `../../src/lib/${dir}/${file}`);

export { createSuppressionChecker } from "../../src/lib/suppression/check";
export { listAccounts } from "../../src/lib/accounts/list";

// BP-11 (tests-ahead/bp-11): the single region edit and the gate the bulk action must reuse.
//   setPersonRegion(db, ctx, { personId, region, idempotencyId }) -> ActionResult
export const { setPersonRegion } = await load("compliance", "region");

// BP-09 (tests-ahead/bp-09 / bp-11 seams): approve_sequence() is the only approval write path.
// BP-09 shipped approveSequence(db, ApprovalCtx, ...): GC-A1 needs a signed-in user's click, so the
// seam adds that to the tests' plain owner context (D599: seam adaptation, assertions unchanged).
const approval = await load("approval", "approve");
// The fixture sequence has no research behind it, so it is flagged unusual: the Owner opens the
// evidence first, as on the card (DECK.evidence.open), then approves.
export const approveSequence = async (db: unknown, ctx: { role: string; ws: string; actorId: string | null }, input: { sequenceId: string; version: number; idempotencyId?: string }) => {
  // BP-25 (D673): approval needs the card's What argues against; answered first as tests/support/seams.ts does.
  await (await import("./seams")).answerAgainst(db as Parameters<typeof import("./seams").answerAgainst>[0], ctx.ws, input.sequenceId);
  await approval.markEvidenceOpened(db, ctx, { sequenceId: input.sequenceId });
  return approval.approveSequence(db, { ...ctx, actorKind: "user", gesture: "click", session: { signedIn: true, email: "founder@example.com" } }, input);
};

// BP-17 (tests-ahead/bp-17): "They didn't show" marks meetings.status no_show.
//   markNoShow(db, ctx, { meetingId, nowMs }) -> ActionResult
export const { markNoShow } = await load("meetings", "outcome");
