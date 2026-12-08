// Moved from JOB-44.bp26.test.ts (tests-first d26e19e), tests verbatim: BP-26 part 2 (D596), needs BP-17 (markNoShow, meetings no_show) and the BP-26 part 2 no-show scan.
// Listed in tests/ci-exclusions.json needsProvider. Modules not on main yet load through a path tsc
// does not follow (top-level await), so typecheck passes before they exist.
// JOB-44 re-test for BP-26 (D594): jobs run only while the app is open. A no-show found at 3 am
// while the laptop was closed gets its task at the next open, BEFORE anything else is sent.
//
// Assumed API: @/lib/jobs/on-open runOnOpen(db, { ws, nowMs, zone }) -> { ran: string[] } (job kinds in
// the order they ran); the BP-26 no-show scan kind is NO_SHOW_SCAN_JOB from @/lib/followups/no-show.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { FOUNDER_ZONE, HOUR, ownerCtx, seedAccount, seedMeeting, tasks } from "../support/bp26";
import { markNoShow } from "../support/seams-bp26.post";
const { runOnOpen } = (await import(/* @vite-ignore */ "../../src/lib/jobs/" + "on-open")) as any;
const { NO_SHOW_SCAN_JOB } = (await import(/* @vite-ignore */ "../../src/lib/followups/" + "no-show")) as any;

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-44 (BP-26): a no-show found while the app was closed", () => {
  it("is turned into a task at the next open, before any send job runs", async () => {
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "meeting", people: [{ timeZone: "America/New_York" }] });
    const threeAm = Date.parse("2026-12-08T08:00:00Z"); // 03:00 New York; the app is closed
    const meetingId = await seedMeeting(db, w, { startsAtMs: threeAm - HOUR });
    await markNoShow(db, ownerCtx(w.ws), { meetingId, nowMs: threeAm });
    expect(await tasks(db, "no_show_slots")).toHaveLength(0); // nothing assumed to run in the background
    const open = threeAm + 6 * HOUR; // next open, 09:00 New York
    const { ran } = await runOnOpen(db, { ws: w.ws, nowMs: open, zone: FOUNDER_ZONE });
    const scanAt = ran.indexOf(NO_SHOW_SCAN_JOB);
    expect(scanAt).toBeGreaterThanOrEqual(0);
    const firstSend = ran.findIndex((k: string) => /send/i.exec(k) && k !== NO_SHOW_SCAN_JOB);
    if (firstSend >= 0) expect(scanAt).toBeLessThan(firstSend);
    expect(await tasks(db, "no_show_slots")).toHaveLength(1);
  });
});
