// BP-03e acceptance: reply capture (F-S5-12) and capture health (GC-J1). Replies in Inbox or
// Spam stop the unsent sends on that thread or to that sender within one 60 s check, a reply
// 1 s before a send cancels it, health is "Checking…" until the first full check, a failing
// check blocks sending, revoked access turns capture BAD, a 429 backs off, an expired history
// checkpoint triggers a full search, and the Reply watcher is optional (sends still check).
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend } from "@/lib/send/outbox";
import { startSendSession, type SendSession } from "@/lib/send/session";
import { runReplyCheck, CHECK_INTERVAL_MS, type CapturedReply } from "@/lib/mail/reply-check";
import { getCaptureView, CAPTURE_STALE_MS } from "@/lib/mail/capture";
import { watcherStatus, readWatcher, heartbeatLabelName, WATCHER_SILENT_MS } from "@/lib/mail/watcher";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

const lease = (at: number) => ({ deviceId: "laptop", deviceName: "laptop", heartbeatAtMs: at });

async function session(r: MailRig): Promise<SendSession> {
  const s = await startSendSession(r.db, r.ctx, {
    clicked: true,
    token: r.token,
    lease: lease(r.clock.now),
    deviceId: "laptop",
    nowMs: r.clock.now,
    zone: ZONE,
    gmail: r.gmail,
    mailboxId: r.mailboxId,
  });
  if (!s.ok) throw new Error(s.message);
  return s.session;
}

function deps(r: MailRig, s: SendSession | null) {
  return { gmail: r.gmail, session: s, token: r.token, appEnv: "development" as const, allowlist: ALLOWLIST, nowMs: r.clock.now, zone: ZONE };
}

/** First touch sent to Dana, follow-up queued on the same thread. */
async function sentThenQueued(r: MailRig) {
  await runReplyCheck(r.db, r.mailboxId, { gmail: r.gmail, nowMs: r.clock.now });
  const s = await session(r);
  const first = await queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", sendKey: "test:first" }, { nowMs: r.clock.now });
  expect((await processSend(r.db, first.sendId, deps(r, s))).result).toBe("sent");
  const firstRow = await getSend(r.db, first.sendId);
  const follow = await queueSend(
    r.db,
    { ws: r.ws, mailboxId: r.mailboxId, to: TEST_RECIPIENT, subject: "Re: Hello", text: "Following up", sendKey: "test:follow", threadId: firstRow.threadId, inReplyTo: first.messageId },
    { nowMs: r.clock.now },
  );
  return { s, first, firstRow, follow };
}

describe("BP-03e a reply stops unsent sends and notifies within 60 s (F-S5-12)", () => {
  for (const folder of ["INBOX", "SPAM"] as const) {
    it(`a reply in ${folder === "INBOX" ? "Inbox" : "Spam"} stops the queued follow-up and raises a notification`, async () => {
      // @spec: prompts/BP-03e-gmail-core-replies.md "Given a reply in Inbox or Spam from a contact while the app is open Then the account's unsent steps stop and a notification shows within 60 s"
      rig = await mailRig();
      const { first, follow } = await sentThenQueued(rig);
      rig.fake.deliver({ from: `Dana <${TEST_RECIPIENT}>`, inReplyTo: first.messageId, folder, body: "Sounds good, let's talk" });

      rig.clock.now += CHECK_INTERVAL_MS; // the next 60 s check
      const seen: CapturedReply[] = [];
      const res = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now, notify: (r) => seen.push(r) });
      expect(res.ok).toBe(true);
      expect(res.replies).toHaveLength(1);
      expect(seen).toHaveLength(1);
      expect(seen[0].auto).toBe(false);
      expect(seen[0].folder).toBe(folder === "INBOX" ? "inbox" : "spam");

      const row = await getSend(rig.db, follow.sendId);
      expect(row.status).toBe("cancelled");
      expect(row.cancelReason).toBe("reply");
      expect(await count(rig.db, "select count(*)::int as n from replies where status = 'captured'")).toBe(1);
      expect(await count(rig.db, "select count(*)::int as n from reply_bodies")).toBe(1);
    });
  }

  it("an auto-reply recognised by its headers does not stop the sends and is not announced", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "auto-replies recognised by headers (no AI)"
    rig = await mailRig();
    const { first, follow } = await sentThenQueued(rig);
    rig.fake.deliver({ from: TEST_RECIPIENT, inReplyTo: first.messageId, subject: "Out of office", headers: { "Auto-Submitted": "auto-replied" } });
    rig.clock.now += CHECK_INTERVAL_MS;
    const seen: CapturedReply[] = [];
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now, notify: (r) => seen.push(r) });
    expect(seen).toHaveLength(0);
    expect((await getSend(rig.db, follow.sendId)).status).toBe("queued");
    expect(await count(rig.db, "select count(*)::int as n from replies where is_auto_reply")).toBe(1);
  });
});

describe("BP-03e a reply 1 second before a due send cancels it (EM-69, GC-C1)", () => {
  it("the pre-send check finds the reply and the send is cancelled", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given a reply arriving 1 second before a due send Then the pre-send check finds it and the send is cancelled"
    rig = await mailRig();
    const { s, first, follow } = await sentThenQueued(rig);
    rig.clock.now += 30_000; // the last periodic check ran 30 s ago
    rig.fake.deliver({ from: TEST_RECIPIENT, inReplyTo: first.messageId, atMs: rig.clock.now - 1000 });
    const sendsBefore = rig.fake.sendCount();
    const out = await processSend(rig.db, follow.sendId, deps(rig, s));
    expect(out.result).toBe("cancelled");
    expect((await getSend(rig.db, follow.sendId)).status).toBe("cancelled");
    expect(rig.fake.sendCount()).toBe(sendsBefore);
  });
});

describe("BP-03e capture health (GC-J1)", () => {
  it("a newly connected inbox shows Checking… and turns healthy only after the first full check", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given a newly connected inbox Then capture shows \"Checking…\" and turns healthy only after the first full check"
    rig = await mailRig();
    const before = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(before.state).toBe("checking");
    expect(before.words).toBe("Checking…");
    rig.fake.failNext("messages.list", { status: 500 });
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("checking");
    const ok = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(ok.ok).toBe(true);
    expect(ok.fullSearch).toBe(true);
    const after = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(after.state).toBe("healthy");
  });

  it("a Gmail check failing for 6 minutes blocks a due step with Replies not checked", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given the Gmail check failing for 6 minutes with a step due Then the step is blocked with \"Replies not checked\""
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:due" }, { nowMs: rig.clock.now });
    rig.fake.failNext("history.list", { status: 500 }, 20);
    rig.fake.failNext("messages.list", { status: 500 }, 20);
    for (let i = 0; i < 6; i++) {
      rig.clock.now += MIN;
      const r = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
      expect(r.ok).toBe(false);
    }
    expect(rig.clock.now - (await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).lastCheckOkAtMs!).toBeGreaterThanOrEqual(CAPTURE_STALE_MS);
    const view = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(view.state).toBe("bad");
    const out = await processSend(rig.db, q.sendId, deps(rig, s));
    expect(out.result).toBe("blocked");
    if (out.result === "blocked") {
      expect(out.code).toBe("REPLY_CAPTURE_UNHEALTHY");
      expect(out.message).toBe("Replies not checked");
    }
    expect(rig.fake.callCount("messages.send")).toBe(0);
    expect((await getSend(rig.db, q.sendId)).status).toBe("queued");
  });

  it("revoked Gmail access turns capture BAD, pauses sending and says what happened in plain words", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given revoked Gmail access or a password change Then capture turns BAD, sending pauses, and the founder sees what happened in plain words"
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:revoked" }, { nowMs: rig.clock.now });
    rig.fake.revoke();
    rig.clock.now += MIN;
    const r = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.ok).toBe(false);
    const view = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(view.state).toBe("bad");
    expect(view.words).toMatch(/google/i);
    expect(view.fix).toMatch(/reconnect/i);
    const callsBefore = rig.fake.calls.length;
    const out = await processSend(rig.db, q.sendId, deps(rig, s));
    expect(out.result).toBe("blocked");
    if (out.result === "blocked") expect(out.code).toBe("GMAIL_NEEDS_SIGN_IN");
    expect(rig.fake.calls.length).toBe(callsBefore); // no further attempts (DB-93)
    // Periodic checks stop too until the founder reconnects.
    rig.clock.now += MIN;
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(rig.fake.calls.length).toBe(callsBefore);
  });

  it("a 429 on history.list backs off and the health line says checking paused", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given a 429 on history.list Then checks back off and the health line says \"checking paused\""
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    rig.fake.failNext("history.list", { status: 429, body: { error: { code: 429, message: "User-rate limit exceeded", status: "RESOURCE_EXHAUSTED" } } });
    rig.clock.now += MIN;
    const r = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.ok).toBe(false);
    expect(r.code).toBe("rate_limited");
    const view = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(view.state).toBe("paused");
    expect(view.words.toLowerCase()).toContain("checking paused");
    // The next 60 s tick is inside the back-off: no request is made.
    const calls = rig.fake.callCount("history.list");
    rig.clock.now += 30_000;
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(rig.fake.callCount("history.list")).toBe(calls);
    // After the back-off it checks again and recovers.
    rig.clock.now += 15 * MIN;
    const again = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(again.ok).toBe(true);
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("healthy");
  });
});

describe("BP-03e expired history checkpoint (EM-73)", () => {
  it("a 404 on the stored historyId runs a full Inbox + Spam search first; healthy only after it", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given a stored historyId that Gmail answers with 404 and a reply received meanwhile When the check runs Then a full Inbox + Spam search finds the reply"
    rig = await mailRig();
    const { first, follow } = await sentThenQueued(rig);
    rig.clock.now += 3 * 24 * 60 * MIN; // away for three days
    rig.token = { ...rig.token, expiresAtMs: rig.clock.now + 60 * MIN };
    rig.fake.deliver({ from: TEST_RECIPIENT, inReplyTo: first.messageId, folder: "SPAM", atMs: rig.clock.now - 24 * 60 * MIN });
    rig.fake.expireHistory();

    // The full search itself fails once: capture must not claim healthy.
    rig.fake.failNext("messages.list", { status: 500 });
    const failed = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(failed.ok).toBe(false);
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("checking");

    const res = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(res.ok).toBe(true);
    expect(res.fullSearch).toBe(true);
    expect(res.replies).toHaveLength(1);
    expect((await getSend(rig.db, follow.sendId)).status).toBe("cancelled");
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("healthy");
    // A new checkpoint was stored: the next check is incremental again.
    rig.clock.now += MIN;
    const next = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(next.ok).toBe(true);
    expect(next.fullSearch).toBe(false);
  });
});

describe("BP-03e Reply watcher heartbeat (SEC-54)", () => {
  it("no heartbeat for 31 minutes shows a warning, and sends still check Gmail first", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given no Reply watcher heartbeat for 31 minutes Then a warning shows, and sends still check Gmail first"
    rig = await mailRig();
    const lastRun = rig.clock.now - 31 * MIN;
    rig.fake.addLabel(heartbeatLabelName(lastRun), { hidden: true });
    const w = await readWatcher(rig.db, rig.mailboxId, rig.gmail, { nowMs: rig.clock.now });
    expect(w.lastRunMs).toBe(Math.floor(lastRun / MIN) * MIN);
    const status = watcherStatus(w.lastRunMs, rig.clock.now);
    expect(status.state).toBe("silent");
    expect(status.words).toMatch(/reply watcher/i);
    expect(watcherStatus(rig.clock.now - WATCHER_SILENT_MS + MIN, rig.clock.now).state).toBe("running");

    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:watcher" }, { nowMs: rig.clock.now });
    const historyCalls = rig.fake.callCount("history.list");
    expect((await processSend(rig.db, q.sendId, deps(rig, s))).result).toBe("sent");
    expect(rig.fake.callCount("history.list")).toBe(historyCalls + 1); // the pre-send check ran
    const order = rig.fake.calls.map((c) => c.op);
    expect(order.lastIndexOf("history.list")).toBeLessThan(order.lastIndexOf("messages.send"));
  });
});
