// DB-103 re-test (BP-13b drill 1): Safari's storage purge after 7 days away. Given a wiped
// browser database and a verified Drive backup, When the app opens, Then data is restored and the
// header says "Restored from backup (time)"; sending waits until the post-restore check finishes.
import { describe, it, expect, afterEach } from "vitest";
import { drillWorld, refusedForRestoreHold, DAY, type DrillWorld } from "../support/drills";

let w: DrillWorld | null = null;
afterEach(async () => {
  await w?.close();
  w = null;
});

describe("DB-103 (drills) a purged browser restores itself from Drive", () => {
  it("wiped after 7 days: restored with matching counts, the header says when, sending held until verified", async () => {
    w = await drillWorld();
    await w.replyCheck();
    const q = await w.queue("dana@example.com", "db103:one");
    expect((await w.backupNow()).ok).toBe(true);
    const before = await w.counts();
    w.advance(7 * DAY);
    await w.wipe();
    expect((await w.counts()).sends ?? 0).toBe(0);
    w.rig.fake.failNext("messages.list", { status: 503 });
    const r = await w.openApp();
    expect(r.restored).toBe(true);
    expect(r.header.text).toMatch(/^Restored from backup \(.+\)$/);
    expect(r.header.text).toMatch(/7 d ago/);
    expect(await w.counts()).toEqual(before);
    expect(refusedForRestoreHold(await w.canSend(q.sendId))).toBe(true);
  });
});
