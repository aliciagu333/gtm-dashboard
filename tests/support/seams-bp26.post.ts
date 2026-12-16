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
export const { approveSequence } = await load("approval", "approve");

// BP-17 (tests-ahead/bp-17): "They didn't show" marks meetings.status no_show.
//   markNoShow(db, ctx, { meetingId, nowMs }) -> ActionResult
export const { markNoShow } = await load("meetings", "outcome");
