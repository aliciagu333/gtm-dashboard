// BP-13b acceptance: the data-safety drills (scope items 1-10) rehearsed end to end on the
// fakes, asserting on the database and on what fake Gmail actually received. Each test is one
// acceptance line of prompts/BP-13b-data-safety-drills.md, plus the combined failures the prompt
// asks for (Safari purge while a send session was open; a corrupt newest backup plus an opt-out
// in between). The drill world (tests/support/drills.ts) is the only seam to module signatures.
import { describe, it, expect, afterEach } from "vitest";
import {
  drillWorld,
  refusedForRestoreHold,
  refusedForBackup,
  isPlainMessage,
  TabClosed,
  DAY,
  HOUR,
  type DrillWorld,
} from "../support/drills";
import { runAction } from "../../src/lib/db/action";

const DANA = "dana@example.com";
const LEE = "lee@example.com";
const SAM = "sam@example.com";

const worlds: DrillWorld[] = [];
async function world(): Promise<DrillWorld> {
  const w = await drillWorld();
  worlds.push(w);
  return w;
}
afterEach(async () => {
  while (worlds.length) await worlds.pop()!.close();
});

/** One email to `to` actually sent through Gmail before the drill starts (so a reply has a thread). */
async function sentOnce(w: DrillWorld, to: string, key: string) {
  await w.replyCheck();
  const q = await w.queue(to, key);
  const out = await w.process(q.sendId);
  expect(out.result).toBe("sent");
  return q;
}

describe("BP-13b data-safety drills (acceptance)", () => {
  // @spec: prompts/BP-13b-data-safety-drills.md "Given site storage wiped after 7 simulated days When the app opens Then data is restored from the newest verified backup, counts match, and sending stays blocked until the restore is verified (DB-103)."
  it("drill 1 Safari purge: wiped after 7 days → auto-restore, counts match, sending blocked until verified (and a send session that was open never double-sends)", async () => {
    const w = await world();
    const first = await sentOnce(w, DANA, "drill1:first");
    const follow = await w.queue(DANA, "drill1:follow");
    const backup = await w.backupNow();
    expect(backup.ok).toBe(true);
    const before = await w.counts();
    const emailsBefore = w.emailsTo(DANA);

    w.advance(7 * DAY);
    await w.wipe();
    w.rig.fake.failNext("messages.list", { status: 503 }, 3); // the post-restore Gmail search fails at first
    const r = await w.openApp();

    expect(r.restored).toBe(true);
    expect(r.usedBackupId).toBe(backup.backupId);
    expect(r.header.text).toMatch(/Restored from backup/);
    expect(await w.counts()).toEqual(before);
    expect(r.recovery).toBe("pending");
    expect(await w.restoreHold()).toBe(true);
    expect(refusedForRestoreHold(await w.canSend(follow.sendId))).toBe(true);
    expect((await w.trySend(follow.sendId)).result).toBe("gate_refused");
    expect(w.emailsTo(DANA)).toBe(emailsBefore);

    const done = await w.resumeRecovery();
    expect(done.recovery).toBe("done");
    expect(await w.restoreHold()).toBe(false);
    expect(refusedForRestoreHold(await w.canSend(follow.sendId))).toBe(false);
    // The email sent before the purge is never sent again from the restored copy.
    expect(w.rig.fake.sentWithMessageId(first.messageId)).toHaveLength(1);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given device A ahead of the newest backup When device B restores an older version Then A is never overwritten and is offered a comparison (DB-110)."
  it("drill 2 stale backup: device B's older version never overwrites device A; A is offered a comparison", async () => {
    const a = await world();
    await a.queue(DANA, "drill2:one");
    const b1 = await a.backupNow();
    expect(b1.ok).toBe(true);
    const b = await a.secondDevice("phone");
    worlds.push(b);
    // A keeps working and is now ahead of every backup.
    await a.queue(LEE, "drill2:two");
    await a.queue(SAM, "drill2:three");
    const aCounts = await a.counts();
    const aCounter = await a.db.changeCounter();
    // B (holding the older version) backs it up: the newest backup is now older than A.
    const bOut = await b.backupNow();
    expect(bOut.ok).toBe(true);

    const r = await a.openApp();
    expect(r.restored).toBe(false);
    expect(r.decision.action).not.toBe("restore");
    expect(await a.counts()).toEqual(aCounts);
    expect(await a.db.changeCounter()).toBe(aCounter);
    expect(r.comparison).not.toBeNull();
    expect(r.comparison!.local.changeCounter).toBeGreaterThan(r.comparison!.backup.changeCounter);
    expect(r.comparison!.backup.deviceId).toBe("phone");
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given a truncated newest backup Then the previous verified backup is used and the header shows the problem (DB-111)."
  it("drill 3 corrupt backup: a truncated newest backup is skipped, the previous verified one is restored, the header says so; an opt-out made in between still holds", async () => {
    const w = await world();
    await w.queue(DANA, "drill3:one");
    const b1 = await w.backupNow();
    expect(b1.ok).toBe(true);
    const atB1 = await w.counts();
    // Between the two backups: a manual do-not-contact (only the Drive suppression file outlives b1).
    await w.suppressor.suppress(w.rig.ws, { email: LEE }, "dnc_manual");
    await w.queue(SAM, "drill3:two");
    w.advance(HOUR);
    const b2 = await w.backupNow();
    expect(b2.ok).toBe(true);
    const files = w.drive.backupFiles();
    w.drive.truncate(files[files.length - 1].id);

    await w.wipe();
    const r = await w.openApp();
    expect(r.restored).toBe(true);
    expect(r.usedBackupId).toBe(b1.backupId);
    expect(isPlainMessage(r.header.problem)).toBe(true);
    const restored = await w.counts();
    for (const t of ["sends"]) expect(restored[t]).toBe(atB1[t]);
    if (r.recovery !== "done") await w.resumeRecovery();
    expect(await w.checker.isSuppressed(w.rig.ws, { email: LEE })).toBe(true);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given a STOP reply after the newest backup When that backup is restored Then the opt-out is re-applied before any send and no email reaches that person (DB-101)."
  it("drill 7 opt-out after backup: a STOP that arrived after the backup is re-applied before any send; nothing reaches that person", async () => {
    const w = await world();
    const first = await sentOnce(w, DANA, "drill7:first");
    const follow = await w.queue(DANA, "drill7:follow");
    expect((await w.backupNow()).ok).toBe(true);
    w.advance(2 * HOUR);
    w.reply(DANA, first.messageId, "STOP");
    // The browser is purged before any reply check saw the STOP (the worst case).
    w.advance(3 * DAY);
    await w.wipe();
    w.rig.fake.failNext("messages.list", { status: 503 }, 3);
    const r = await w.openApp();
    expect(r.restored).toBe(true);
    expect(await w.restoreHold()).toBe(true);
    expect((await w.trySend(follow.sendId)).result).toBe("gate_refused");

    await w.resumeRecovery();
    expect(await w.restoreHold()).toBe(false);
    expect(await w.checker.isSuppressed(w.rig.ws, { email: DANA })).toBe(true);
    expect((await w.trySend(follow.sendId)).result).not.toBe("sent");
    expect(w.emailsTo(DANA)).toBe(1);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given a restore of any kind Then `restore_hold` (BP-13) blocks sending until the Gmail search and Drive suppression merge finish, with a manual suppression made after the backup still in force (DB-101)."
  it("a chosen restore (Restore a version) also holds sending until the Gmail search and Drive suppression merge finish; a later manual suppression stays in force", async () => {
    const w = await world();
    await w.replyCheck();
    const q = await w.queue(LEE, "restorehold:one");
    const b1 = await w.backupNow();
    expect(b1.ok).toBe(true);
    w.advance(HOUR);
    await w.suppressor.suppress(w.rig.ws, { email: LEE }, "dnc_manual");
    w.rig.fake.failNext("messages.list", { status: 503 }, 3);

    const r = await w.restoreVersion(b1.backupId!);
    expect(r.restored).toBe(true);
    expect(await w.restoreHold()).toBe(true);
    expect(refusedForRestoreHold(await w.canSend(q.sendId))).toBe(true);
    await w.resumeRecovery();
    expect(await w.restoreHold()).toBe(false);
    expect(await w.checker.isSuppressed(w.rig.ws, { email: LEE })).toBe(true);
    expect((await w.trySend(q.sendId)).result).toBe("gate_refused");
    expect(w.emailsTo(LEE)).toBe(0);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given a crash injected at each step of the send path Then each run ends with exactly one email or none (GC-B6 re-test)."
  describe("drill 8 crash mid-send on each step of the send path", () => {
    type Crash = "after_queue" | "network_before_gmail" | "accepted_answer_lost" | "accepted_then_503" | "accepted_before_local_commit";
    const cases: Array<{ crash: Crash; expectOne: boolean }> = [
      { crash: "after_queue", expectOne: true },
      { crash: "network_before_gmail", expectOne: false },
      { crash: "accepted_answer_lost", expectOne: true },
      { crash: "accepted_then_503", expectOne: true },
      { crash: "accepted_before_local_commit", expectOne: true },
    ];
    for (const c of cases) {
      it(`${c.crash}: exactly one email or none, never two`, async () => {
        const w = await world();
        await w.replyCheck();
        const q = await w.queue(DANA, `drill8:${c.crash}`);
        const snapBefore = await w.snapshot();
        if (c.crash === "after_queue") {
          await w.crashTo(snapBefore);
        } else {
          if (c.crash === "network_before_gmail") w.rig.fake.failNext("messages.send", { kind: "throw" });
          if (c.crash === "accepted_answer_lost" || c.crash === "accepted_before_local_commit") w.rig.fake.failNext("messages.send", { kind: "accept_then_throw" });
          if (c.crash === "accepted_then_503") w.rig.fake.failNext("messages.send", { kind: "accept_then_503" });
          await w.process(q.sendId);
          await w.crashTo(c.crash === "accepted_before_local_commit" ? snapBefore : await w.snapshot());
        }
        // Reopen: the app reaps, reconciles and runs the worker again — twice, as a retry storm would.
        w.advance(11 * 60_000);
        for (let i = 0; i < 2; i++) {
          await w.reconcile();
          await w.process(q.sendId);
        }
        const copies = w.rig.fake.sentWithMessageId(q.messageId).length;
        expect(copies).toBeLessThanOrEqual(1);
        expect(w.rig.fake.sendCount()).toBeLessThanOrEqual(1);
        if (c.expectOne) expect(copies).toBe(1);
        expect(["sent", "send_unknown", "queued", "failed_not_sent"]).toContain(await w.sendStatus(q.sendId));
      });
    }
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given Google disabling our sign-in client Then sending, reply checks and backups pause with a plain message, local data stays readable, and nothing is lost (SEC-48)."
  it("drill 9 Google disables our sign-in client: sending, reply checks and backups pause with a plain message; local data stays readable; nothing lost", async () => {
    const w = await world();
    await w.replyCheck();
    const q1 = await w.queue(DANA, "drill9:one");
    const q2 = await w.queue(LEE, "drill9:two");
    expect((await w.backupNow()).ok).toBe(true);
    const before = await w.counts();

    w.disableGoogleClient();
    const r = await w.openApp();
    expect(r.restored).toBe(false);
    expect(r.paused).toEqual({ sending: true, replyChecks: true, backups: true, message: expect.any(String) });
    expect(isPlainMessage(r.paused.message)).toBe(true);
    expect(r.paused.message).toMatch(/Google/);

    expect((await w.backupNow()).ok).toBe(false);
    for (const q of [q1, q2]) expect((await w.trySend(q.sendId)).result).not.toBe("sent");
    expect(w.rig.fake.sendCount()).toBe(0);
    // Local data stays readable and nothing is lost.
    expect(await w.counts()).toEqual(before);
    expect((await w.db.query("select id from sends")).rows).toHaveLength(2);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given two devices and two tabs due to send the same step Then exactly one email is sent (DB-114 re-test)."
  it("drill 10 two devices and two tabs due to send the same step: exactly one email", async () => {
    const a = await world();
    await a.replyCheck();
    const q = await a.queue(DANA, "drill10:step1");
    expect((await a.backupNow()).ok).toBe(true);
    const b = await a.secondDevice("phone");
    worlds.push(b);
    await Promise.all([a.process(q.sendId), a.process(q.sendId), b.process(q.sendId), b.process(q.sendId)]);
    a.advance(11 * 60_000);
    await a.reconcile();
    await b.reconcile(b.db);
    await Promise.all([a.process(q.sendId), b.process(q.sendId)]);
    expect(a.rig.fake.sendCount()).toBe(1);
    expect(a.rig.fake.sentWithMessageId(q.messageId)).toHaveLength(1);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given a tab closed mid-upload When the app reopens Then the upload resumes or restarts, is verified, and sending waits until it is (DB-112)."
  it("drill 4 interrupted backup: a tab closed mid-upload reopens, the backup restarts and verifies, and sending waits until it does", async () => {
    const w = await world();
    await w.replyCheck();
    expect((await w.backupNow()).ok).toBe(true);
    const q = await w.queue(DANA, "drill4:one");
    let closedAt: Blob | File | null = null;
    w.drive.onNextCreate(async () => {
      closedAt = await w.snapshot();
      throw new TabClosed();
    });
    const out = await w.backupNow();
    expect(out.ok).toBe(false);
    const filesBefore = w.drive.backupFiles().length;
    await w.crashTo(closedAt!);
    expect(refusedForBackup(await w.canSend(q.sendId))).toBe(true);

    const r = await w.openApp();
    expect(r.restored).toBe(false);
    expect(w.drive.backupFiles().length).toBe(filesBefore + 1);
    expect(refusedForBackup(await w.canSend(q.sendId))).toBe(false);
    expect((await w.header()).text).toMatch(/Backed up/);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given Drive full Then backups fail with a plain message, sending blocks after 24 h, and freeing space clears the block (DB-113)."
  it("drill 5 Drive full: backups fail with a plain message, sending blocks after 24 h, freeing space clears it", async () => {
    const w = await world();
    await w.replyCheck();
    expect((await w.backupNow()).ok).toBe(true);
    const t0 = w.clock.now;
    const q = await w.queue(DANA, "drill5:one");
    w.drive.full = true;
    w.advance(HOUR);
    const fail = await w.backupNow();
    expect(fail.ok).toBe(false);
    expect(fail.code).toBe("quota_full");
    const h = await w.header();
    expect(h.text).toMatch(/Not backed up/);
    expect(isPlainMessage(h.problem)).toBe(true);
    expect(h.problem).toMatch(/Drive/);
    expect(h.problem).toMatch(/space/i);

    w.clock.now = t0 + 23 * HOUR;
    expect(refusedForBackup(await w.canSend(q.sendId))).toBe(false);
    w.clock.now = t0 + 24 * HOUR + 60_000;
    expect(refusedForBackup(await w.canSend(q.sendId))).toBe(true);

    w.drive.full = false;
    expect((await w.backupNow()).ok).toBe(true);
    expect(refusedForBackup(await w.canSend(q.sendId))).toBe(false);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given the device's quota full Then the write fails cleanly with nothing partial and a plain message (ARCHITECTURE_V2_INTEGRITY §3)."
  it("drill 6 quota full on the device: the write fails cleanly, nothing partial, a plain message; mid-recovery it keeps sending held", async () => {
    const w = await world();
    await w.replyCheck();
    const q = await w.queue(DANA, "drill6:one");
    expect((await w.backupNow()).ok).toBe(true);
    await w.wipe();
    w.rig.fake.failNext("messages.list", { status: 503 }, 3);
    await w.openApp();
    expect(await w.restoreHold()).toBe(true);
    const before = await w.counts();

    w.fillDeviceQuota();
    const res = await runAction(w.db, w.rig.ctx, {
      name: "settings.set",
      idempotencyId: "drill6:write",
      run: async (tx) => {
        await tx.query("insert into settings_local(name, value) values ('drill6', '1'::jsonb)");
      },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("quota_exceeded");
      expect(isPlainMessage(res.message)).toBe(true);
    }
    // The post-restore merge cannot be written either: it fails cleanly and the hold stays on.
    const r = await w.resumeRecovery();
    expect(r.recovery).not.toBe("done");
    expect(await w.restoreHold()).toBe(true);
    expect(refusedForRestoreHold(await w.canSend(q.sendId))).toBe(true);
    expect(await w.counts()).toEqual(before);
    expect(w.emailsTo(DANA)).toBe(0);
  });
});
