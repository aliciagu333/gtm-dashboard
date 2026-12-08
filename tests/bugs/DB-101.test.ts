// DB-101 (home BP-13b): a restore from a backup must not lose opt-outs made after it. Given a
// backup at T0 and 3 unsubscribes after T0 (a STOP reply in Gmail, an unsubscribe-link opt-out
// and a manual do-not-contact, the last two kept in BP-13's add-only Drive suppression file),
// When the backup is restored and replayed, Then all 3 are suppressed, and sending (BP-13's
// restore_hold, the browser's kill switch for this case) stayed on hold until the replay finished.
import { describe, it, expect, afterEach } from "vitest";
import { drillWorld, refusedForRestoreHold, DAY, HOUR, type DrillWorld } from "../support/drills";

const DANA = "dana@example.com";
const LEE = "lee@example.com";
const SAM = "sam@example.com";

let w: DrillWorld | null = null;
afterEach(async () => {
  await w?.close();
  w = null;
});

describe("DB-101 opt-outs made after the latest backup survive a restore", () => {
  it("3 unsubscribes after T0 are all suppressed after restore + replay, and sending held until the replay finished", async () => {
    w = await drillWorld();
    await w.replyCheck();
    const sent = await w.queue(DANA, "db101:first");
    expect((await w.process(sent.sendId)).result).toBe("sent");
    const next: Record<string, { sendId: string; messageId: string }> = {
      [DANA]: await w.queue(DANA, "db101:dana2"),
      [LEE]: await w.queue(LEE, "db101:lee1"),
      [SAM]: await w.queue(SAM, "db101:sam1"),
    };
    const t0 = await w.backupNow();
    expect(t0.ok).toBe(true);

    // After T0: three opt-outs.
    w.advance(HOUR);
    w.reply(DANA, sent.messageId, "Please stop emailing me. Unsubscribe.");
    await w.suppressor.suppress(w.rig.ws, { email: SAM }, "unsubscribe_link");
    await w.suppressor.suppress(w.rig.ws, { email: LEE }, "dnc_manual");
    const emailsBefore = w.rig.fake.sendCount();

    w.advance(2 * DAY);
    await w.wipe();
    w.rig.fake.failNext("messages.list", { status: 503 }, 3);
    const r = await w.openApp();
    expect(r.restored).toBe(true);
    expect(r.usedBackupId).toBe(t0.backupId);

    // The hold is on until the replay has finished: at every step before that, no send to anyone.
    let rec = r;
    for (let i = 0; i < 6 && rec.recovery !== "done"; i++) {
      expect(await w.restoreHold()).toBe(true);
      for (const q of Object.values(next)) {
        expect(refusedForRestoreHold(await w.canSend(q.sendId))).toBe(true);
        expect((await w.trySend(q.sendId)).result).toBe("gate_refused");
      }
      rec = await w.resumeRecovery();
    }
    expect(rec.recovery).toBe("done");
    expect(await w.restoreHold()).toBe(false);

    for (const email of [DANA, LEE, SAM]) {
      expect(await w.checker.isSuppressed(w.rig.ws, { email })).toBe(true);
      expect((await w.trySend(next[email].sendId)).result).not.toBe("sent");
    }
    expect(w.rig.fake.sendCount()).toBe(emailsBefore);
  });
});
