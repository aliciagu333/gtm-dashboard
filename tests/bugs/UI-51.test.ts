// UI-51 (BP-09): stale UI after another tab acts. Tab A edits; tab B (watching on `db:changed`)
// sees "This changed. Review again" with the diff, its old-version approve is stale_version, and
// the button binds to the new version.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { channelHub } from "../support/queue";
import { T0, ownerCtx } from "../support/drafting";
import { approverCtx, seedSequence, emailBody } from "../support/approval";
import { approveSequence, watchApprovalView } from "@/lib/approval/approve";
import { editStep } from "@/lib/queue/edit";
import { publishChanges, CHANGE_CHANNEL } from "@/lib/db/changes";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-51 two tabs: A edits, B approves the old copy", () => {
  it("B is told it changed, sees the diff, and only the new version can be approved", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    const { FakeChannel } = channelHub();
    publishChanges.useChannel(new FakeChannel(CHANGE_CHANNEL));
    let tabB: { version: number; changedNotice: string | null; diff: Array<{ stepNo: number }> } = { version: 1, changedNotice: null, diff: [] };
    const stop = watchApprovalView(db, s.ws, s.sequenceId, { shownVersion: 1, channel: new FakeChannel(CHANGE_CHANNEL) }, (v) => (tabB = v));
    await editStep(db, ownerCtx(s.ws), { stepId: s.stepIds[1], body: emailBody("Changed in tab A.") });
    await expect.poll(() => tabB.changedNotice).toBe("This changed. Review again");
    expect(tabB.diff.map((d) => d.stepNo)).toEqual([2]);
    expect(tabB.version).toBe(2);
    expect(await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).toMatchObject({ ok: false, code: "stale_version" });
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: tabB.version, nowMs: T0 })).ok).toBe(true);
    stop();
  });
});
