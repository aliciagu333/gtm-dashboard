// UI-52 (re-test at BP-09): approve in tab 1; tab 2 learns through `db:changed` that the card is
// approved, and its approve returns already_approved.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { channelHub } from "../support/queue";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence } from "../support/approval";
import { approveSequence, watchApprovalView } from "@/lib/approval/approve";
import { publishChanges, CHANGE_CHANNEL } from "@/lib/db/changes";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-52 two tabs, one approval", () => {
  it("tab 2 shows approved and its approve is already_approved", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const { FakeChannel } = channelHub();
    publishChanges.useChannel(new FakeChannel(CHANGE_CHANNEL));
    let tab2: { approved: boolean } = { approved: false };
    const stop = watchApprovalView(db, s.ws, s.sequenceId, { shownVersion: 1, channel: new FakeChannel(CHANGE_CHANNEL) }, (v) => (tab2 = v));
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    await expect.poll(() => tab2.approved).toBe(true);
    expect(await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).toMatchObject({ ok: false, code: "already_approved" });
    stop();
  });
});
