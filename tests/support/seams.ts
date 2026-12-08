// Tests-ahead seams for BP-10 to BP-12b (D431, D441, D451, D461): the functions these tests call
// that EARLIER prompts build, re-exported from one file. The names and paths are the tests-ahead
// lane's reading of those prompts (BP-05a suppression check at the CT-1 realModules path, BP-09's
// approval functions in src/lib/approval/ per D410, BP-09's founder-own-address email per D116 as
// amended by D118). If the earlier prompt shipped a different name or path, change the import
// here, in one place, and record it in the consuming prompt's D# block; the assertions stay.
// Imports src by RELATIVE path (tsx under tests/db has no `@/` alias).

// BP-09 (D410): approve_sequence() and Undo are the only approval write paths.
//   approveSequence(db, ctx, { sequenceId, version, idempotencyId }) -> ActionResult
//   undoApproval(db, ctx, { sequenceId, idempotencyId }) -> ActionResult
// D442: BP-09 is not on main yet, so a static import would fail the typecheck of every branch.
// The module is loaded when first called; until BP-09 merges, a call throws (tests that seed an
// approval are listed under needsProvider BP-09 in tests/ci-exclusions.json).
type ApprovalCtx = { role: "owner"; ws: string; actorId: null };
type ApprovalResult = { ok: boolean; code?: string; message?: string };
interface ApprovalModule {
  approveSequence(db: unknown, ctx: ApprovalCtx, a: { sequenceId: string; version: number; idempotencyId: string }): Promise<ApprovalResult>;
  undoApproval(db: unknown, ctx: ApprovalCtx, a: { sequenceId: string; idempotencyId: string }): Promise<ApprovalResult>;
}
const APPROVAL_MODULE = "../../src/lib/approval/approve";
async function approvalModule(): Promise<ApprovalModule> {
  return (await import(/* @vite-ignore */ APPROVAL_MODULE)) as ApprovalModule;
}
export async function approveSequence(...a: Parameters<ApprovalModule["approveSequence"]>): Promise<ApprovalResult> {
  return (await approvalModule()).approveSequence(...a);
}
export async function undoApproval(...a: Parameters<ApprovalModule["undoApproval"]>): Promise<ApprovalResult> {
  return (await approvalModule()).undoApproval(...a);
}

// BP-05a (CT-1 suppression-check, realModules src/lib/suppression/check.ts):
//   createSuppressionChecker(db) -> SuppressionChecker
export { createSuppressionChecker } from "../../src/lib/suppression/check";

// The founder-own-address sender that "Send a test to myself" uses (D116/D118). D442: BP-09's
// sendEmailToSelf is tied to its notifications outbox and is not on main, so BP-11's test mail
// has its own founder-only sender with the same two guards (recipient = signed-in founder,
// never an address in `people`); this seam points at it.
//   sendEmailToSelf(db, { gmail, founderEmail, nowMs }, { to, subject, text }) ->
//     { ok: true, messageId } | { ok: false, code: "not_founder" | "recipient_in_people" | ..., message }
export { sendToFounderOnly as sendEmailToSelf } from "../../src/lib/health/test-mail";
