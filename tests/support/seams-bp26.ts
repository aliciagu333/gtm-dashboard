// BP-26 tests-ahead seams: functions these tests call that EARLIER prompts build, re-exported from
// one file (the tests-ahead/bp-11 seams.ts pattern). If an earlier prompt shipped another name or
// path, change the import here, in one place, and record it in D595; the assertions stay.
// Imports src by RELATIVE path (tsx under tests/db has no `@/` alias).

// BP-05a (CT-1 suppression-check, realModules src/lib/suppression/check.ts).
export { createSuppressionChecker } from "../../src/lib/suppression/check";

// BP-11 (tests-ahead/bp-11): the single region edit and the gate the bulk action must reuse.
//   setPersonRegion(db, ctx, { personId, region, idempotencyId }) -> ActionResult
export { setPersonRegion } from "../../src/lib/compliance/region";

// BP-05b (tests-ahead/bp-05b): listAccounts(db, ws) -> { rows: Array<{ accountId, company, ... }>, total }
export { listAccounts } from "../../src/lib/accounts/list";

// BP-09 (tests-ahead/bp-09 / bp-11 seams): approve_sequence() is the only approval write path.
export { approveSequence } from "../../src/lib/approval/approve";

// BP-17 (tests-ahead/bp-17): "They didn't show" marks meetings.status no_show.
//   markNoShow(db, ctx, { meetingId, nowMs }) -> ActionResult
export { markNoShow } from "../../src/lib/meetings/outcome";
