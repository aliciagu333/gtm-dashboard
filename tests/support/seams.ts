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
export { approveSequence, undoApproval } from "../../src/lib/approval/approve";

// BP-05a (CT-1 suppression-check, realModules src/lib/suppression/check.ts):
//   createSuppressionChecker(db) -> SuppressionChecker
export { createSuppressionChecker } from "../../src/lib/suppression/check";

// BP-09 notification email to the founder's own address (D116/D118, D410): the recipient is
// always the signed-in founder and never a `people` row (lint + database test in BP-09).
//   sendEmailToSelf(db, { gmail, founderEmail, nowMs }, { to, subject, text }) ->
//     { ok: true, sendId } | { ok: false, code: "not_founder" | "is_prospect" | ..., message }
export { sendEmailToSelf } from "../../src/lib/notify/email-self";
