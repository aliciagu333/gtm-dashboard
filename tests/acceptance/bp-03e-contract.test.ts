// BP-03e acceptance: every interaction-contract row changes the database as its row says
// (BR-2). The e2e spec (tests/e2e/bp-03e-sending.spec.ts) checks the screen side.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { getMailbox } from "@/lib/mail/mailbox";
import { getCaptureView } from "@/lib/mail/capture";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { confirmWatcher, heartbeatLabelName } from "@/lib/mail/watcher";
import { startSendSession } from "@/lib/send/session";
import { queueSend, processSend, getSend, decideUnknown, reconcileSends, unconfirmedSends, RECONCILE_WINDOW_MS } from "@/lib/send/outbox";
import { buildRawMessage } from "@/lib/mail/mime";
import { SCOPE } from "@/lib/auth/scopes";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

const audits = (r: MailRig, action: string) => count(r.db, "select count(*)::int as n from audit_log where action = $1", [action]);
const lease = (deviceId: string, at: number) => ({ deviceId, deviceName: deviceId, heartbeatAtMs: at });

async function sessionFor(r: MailRig) {
  const s = await startSendSession(r.db, r.ctx, {
    clicked: true,
    token: r.token,
    lease: lease("laptop", r.clock.now),
    deviceId: "laptop",
    nowMs: r.clock.now,
    zone: ZONE,
    gmail: r.gmail,
    mailboxId: r.mailboxId,
  });
  if (!s.ok) throw new Error(s.message);
  return s.session;
}

/** A send that Gmail answered 503 for, past the reconcile window: the Owner card shows. */
async function unknownSend(r: MailRig) {
  await runReplyCheck(r.db, r.mailboxId, { gmail: r.gmail, nowMs: r.clock.now });
  const s = await sessionFor(r);
  const q = await queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:unknown" }, { nowMs: r.clock.now });
  r.fake.failNext("messages.send", { status: 503 });
  await processSend(r.db, q.sendId, { gmail: r.gmail, session: s, token: r.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: r.clock.now, zone: ZONE });
  r.clock.now += RECONCILE_WINDOW_MS + MIN;
  await reconcileSends(r.db, r.gmail, { nowMs: r.clock.now });
  return { s, q };
}

describe("BP-03e interaction contract rows change the database as their row says (BR-2)", () => {
  it("GMAIL.connect records the scopes, starts Checking…, writes an audit row; the first check makes it healthy", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given any control in the contract When used Then the screen and database change as its row says"
    rig = await mailRig();
    const m = await getMailbox(rig.db, rig.mailboxId);
    expect(m?.address).toBe(FOUNDER);
    expect(m?.scopesGranted).toEqual(expect.arrayContaining([SCOPE.gmailSend, SCOPE.gmailReadonly]));
    expect(await audits(rig, "gmail.connect")).toBe(1);
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).words).toBe("Checking…");
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("healthy");
  });

  it("SEND.session.start holds a fresh session until a time and writes an audit row; another device's lock refuses it", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given any control in the contract When used Then the screen and database change as its row says"
    rig = await mailRig();
    const s = await sessionFor(rig);
    expect(s.untilMs).toBeGreaterThan(rig.clock.now);
    expect(s.untilMs).toBeLessThanOrEqual(rig.token.expiresAtMs);
    expect(await audits(rig, "send.session.start")).toBe(1);
    const other = await startSendSession(rig.db, rig.ctx, {
      clicked: true,
      token: rig.token,
      lease: lease("phone", rig.clock.now),
      deviceId: "laptop",
      nowMs: rig.clock.now,
      zone: ZONE,
      gmail: rig.gmail,
      mailboxId: rig.mailboxId,
    });
    expect(other.ok).toBe(false);
    expect(await audits(rig, "send.session.start")).toBe(1);
  });

  it("SEND.unknown.decide \"It was sent\" records owner_confirmed and an audit row", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "proof_source owner_confirmed"
    rig = await mailRig();
    const { q } = await unknownSend(rig);
    expect((await unconfirmedSends(rig.db)).map((x) => x.id)).toEqual([q.sendId]);
    const r = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "sent" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.ok).toBe(true);
    const row = await getSend(rig.db, q.sendId);
    expect(row.status).toBe("sent");
    expect(row.proofSource).toBe("owner_confirmed");
    expect(await audits(rig, "send.unknown.decide")).toBe(1);
    expect(await unconfirmedSends(rig.db)).toEqual([]);
  });

  it("SEND.unknown.decide \"Send again\" reuses the same row and Message-ID and searches Sent again first", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "a resend reusing the same send row and Message-ID, which first searches Sent again"
    rig = await mailRig();
    const { q } = await unknownSend(rig);
    const r = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "send_again" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.ok).toBe(true);
    const queued = await getSend(rig.db, q.sendId);
    expect(queued.status).toBe("queued");
    expect(queued.messageId).toBe(q.messageId);
    expect(await count(rig.db, "select count(*)::int as n from sends")).toBe(1);
    rig.token = { ...rig.token, expiresAtMs: rig.clock.now + 60 * MIN };
    const s2 = await sessionFor(rig);
    const searchesBefore = rig.fake.callCount("messages.list");
    const out = await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s2, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    expect(out.result).toBe("sent");
    expect(rig.fake.callCount("messages.list")).toBeGreaterThan(searchesBefore);
    expect(rig.fake.sentWithMessageId(q.messageId)).toHaveLength(1);
  });

  it("SEND.unknown.decide closes itself when the message is found in Sent meanwhile", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Found in Sent meanwhile: card closes itself"
    rig = await mailRig();
    const { q } = await unknownSend(rig);
    rig.fake.putSent(buildRawMessage({ from: FOUNDER, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", messageId: q.messageId, gtmId: q.sendId, dateMs: rig.clock.now }));
    const r = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "send_again" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data?.closedBy).toBe("sent_folder");
    const row = await getSend(rig.db, q.sendId);
    expect(row.status).toBe("sent");
    expect(row.proofSource).toBe("sent_folder");
    expect(rig.fake.callCount("messages.send")).toBe(1);
  });

  it("WATCHER.setup \"Check it works\" sees the heartbeat and writes an audit row; none within 5 min says what to check", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Reply watcher running · last ran {time}"
    rig = await mailRig();
    const none = await confirmWatcher(rig.db, rig.ctx, { mailboxId: rig.mailboxId, gmail: rig.gmail, nowMs: rig.clock.now });
    expect(none.ok).toBe(true);
    if (none.ok) {
      expect(none.data?.running).toBe(false);
      expect(none.data?.help).toMatch(/trigger|script/i);
    }
    rig.fake.addLabel(heartbeatLabelName(rig.clock.now - 2 * MIN), { hidden: true });
    const seen = await confirmWatcher(rig.db, rig.ctx, { mailboxId: rig.mailboxId, gmail: rig.gmail, nowMs: rig.clock.now });
    expect(seen.ok).toBe(true);
    if (seen.ok) expect(seen.data?.running).toBe(true);
    expect((await getMailbox(rig.db, rig.mailboxId))?.watcherLastRunAtMs).toBe(Math.floor((rig.clock.now - 2 * MIN) / MIN) * MIN);
    expect(await audits(rig, "watcher.setup.check")).toBe(2);
  });

  it("CAPTURE.view reads health without changing any data", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Last check, last watcher run, health in words"
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const counter = async () => (await rig!.db.query<{ v: string }>("select value as v from app_meta where name = 'change_counter'")).rows[0].v;
    const before = [await counter(), await count(rig.db, "select count(*)::int as n from audit_log")];
    const v = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(v.state).toBe("healthy");
    expect(v.lastCheckOkAtMs).toBe(rig.clock.now);
    expect([await counter(), await count(rig.db, "select count(*)::int as n from audit_log")]).toEqual(before);
  });
});
