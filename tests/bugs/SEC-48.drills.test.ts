// SEC-48 re-test (BP-13b drill 9): Google disables our shared sign-in client. Given token calls,
// Gmail and Drive all refusing, When the app opens and its jobs run, Then sending, reply checks and
// backups pause with a named, plain reason, local data stays readable, and no data is lost.
import { describe, it, expect, afterEach } from "vitest";
import { drillWorld, isPlainMessage, type DrillWorld } from "../support/drills";

let w: DrillWorld | null = null;
afterEach(async () => {
  await w?.close();
  w = null;
});

describe("SEC-48 (drills) a disabled sign-in client pauses everything safely", () => {
  it("every Google call refused: all three pause with a plain reason; nothing sent, nothing lost", async () => {
    w = await drillWorld();
    await w.replyCheck();
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await w.queue("dana@example.com", `sec48d:${i}`)).sendId);
    expect((await w.backupNow()).ok).toBe(true);
    const before = await w.counts();

    w.disableGoogleClient();
    const r = await w.openApp();
    expect(r.paused.sending && r.paused.replyChecks && r.paused.backups).toBe(true);
    expect(isPlainMessage(r.paused.message)).toBe(true);
    expect(isPlainMessage(r.header.problem)).toBe(true);
    for (const id of ids) expect((await w.trySend(id)).result).not.toBe("sent");
    expect((await w.backupNow()).ok).toBe(false);
    expect(w.rig.fake.sendCount()).toBe(0);
    expect(await w.counts()).toEqual(before);
    expect((await w.db.query("select count(*)::int as n from sends where status = 'queued'")).rows[0]).toEqual({ n: 3 });
  });
});
