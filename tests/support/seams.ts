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
import { isProvided, provider, setProviderForTest } from "../../src/lib/contracts/providers";
import type { ApprovalsReader, LiveApproval } from "../../src/lib/contracts/approvals";
import { currentSequenceHash as storedSequenceHash } from "../../src/lib/send/content-hash";
const APPROVAL_MODULE = "../../src/lib/approval/approve";
async function approvalModule(): Promise<ApprovalModule> {
  return (await import(/* @vite-ignore */ APPROVAL_MODULE)) as ApprovalModule;
}
// D463: BP-09's approval functions need the Owner's own gesture and Google session (GC-A1). A
// seed acts as the signed-in founder (outreach.ts FOUNDER) pressing the button; a test that
// passes its own actorKind/gesture/session keeps them, so refusal tests still exercise BP-09.
const SEED_SESSION = { signedIn: true, email: "founder@example.com" };
function asOwnerClick<C extends object>(ctx: C): C {
  return { actorKind: "user", gesture: "click", session: SEED_SESSION, ...ctx };
}
export async function approveSequence(...a: Parameters<ApprovalModule["approveSequence"]>): Promise<ApprovalResult> {
  a[1] = asOwnerClick(a[1]);
  const r = await (await approvalModule()).approveSequence(...a);
  if (r.ok) await recordTestApproval(a[0] as Reader, a[1].ws, a[2].sequenceId, a[2].version);
  return r;
}
export async function undoApproval(...a: Parameters<ApprovalModule["undoApproval"]>): Promise<ApprovalResult> {
  a[1] = asOwnerClick(a[1]);
  const r = await (await approvalModule()).undoApproval(...a);
  if (r.ok) testApprovals.delete(`${a[1].ws}|${a[2].sequenceId}`);
  return r;
}

// BP-12a (D451 seam): canSend reads approvals through provider("approvals-read") (CT-W), whose
// NOT_BUILT default approves nothing, and the provider registry has no per-test database. Until
// BP-09's real reader is registered, every approval made through this seam is recorded here as
// a live approval on the hash of the content stored at that moment (the same rule BP-09's worker
// follows), and served by a test reader. Any later edit of subject, body, recipient or version
// no longer matches, so the gate's approval check is exercised for real. When BP-09 merges,
// register its real reader for the test database instead (setRealProvidersDb + registerRealProviders).
type Reader = Parameters<typeof storedSequenceHash>[0];
const testApprovals = new Map<string, LiveApproval>();
const testReader: ApprovalsReader = {
  async live(ws, subject) {
    return subject.type === "sequence" ? (testApprovals.get(`${ws}|${subject.id}`) ?? null) : null;
  },
  async coversCurrentContent(ws, subject, hash) {
    return subject.type === "sequence" && testApprovals.get(`${ws}|${subject.id}`)?.contentHash === hash;
  },
};
async function recordTestApproval(db: Reader, ws: string, sequenceId: string, version: number): Promise<void> {
  if (isProvided("approvals-read") && provider("approvals-read") !== testReader) return;
  const hash = await storedSequenceHash(db, sequenceId);
  if (!hash) return;
  testApprovals.set(`${ws}|${sequenceId}`, {
    approvalId: `ap_test_${sequenceId}`,
    subject: { type: "sequence", id: sequenceId },
    subjectVersion: version,
    contentHash: hash,
    method: "single",
    approvedAt: "2026-12-07T16:00:00.000Z",
  });
  setProviderForTest("approvals-read", testReader);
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
