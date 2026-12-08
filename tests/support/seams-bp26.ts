// BP-26 tests-ahead seams: functions these tests call that EARLIER prompts build, re-exported from
// one file (the tests-ahead/bp-11 seams.ts pattern). If an earlier prompt shipped another name or
// path, change the import here, in one place, and record it in D595; the assertions stay.
// Imports src by RELATIVE path (tsx under tests/db has no `@/` alias).
// Seams of prompts not merged yet (BP-09, BP-11, BP-17) are in seams-bp26.post.ts (D596).

// BP-05a (CT-1 suppression-check, realModules src/lib/suppression/check.ts).
export { createSuppressionChecker } from "../../src/lib/suppression/check";

// BP-05b (tests-ahead/bp-05b): listAccounts(db, ws) -> { rows: Array<{ accountId, company, ... }>, total }
export { listAccounts } from "../../src/lib/accounts/list";
