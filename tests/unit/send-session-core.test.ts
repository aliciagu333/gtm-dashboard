// Unit tests for the send session gate (D333: src/lib/send/session.ts is in the mutation safety
// core). Nothing sends without that day's click, a fresh token, this device holding the sending
// lock, and a token Gmail accepts right now (EM-22). Each refusal is checked by code AND words.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, MIN, ZONE, FOUNDER, gmailToken, type MailRig } from "../support/mail";
import { startSendSession, sessionAllows, dayKey, SESSION_MAX_MS, type SendSession } from "@/lib/send/session";
import { RENEW_BEFORE_MS } from "@/lib/auth/token";
import { getMailbox, pauseMailbox } from "@/lib/mail/mailbox";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

const lease = (deviceId: string, at: number) => ({ deviceId, deviceName: deviceId === "laptop" ? "Laptop" : "Desk computer", heartbeatAtMs: at });

function input(r: MailRig, over: Partial<Parameters<typeof startSendSession>[2]> = {}) {
  return {
    clicked: true,
    token: r.token,
    lease: lease("laptop", r.clock.now),
    deviceId: "laptop",
    nowMs: r.clock.now,
    zone: ZONE,
    gmail: r.gmail,
    mailboxId: r.mailboxId,
    ...over,
  };
}

async function audits(r: MailRig): Promise<number> {
  return (await r.db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'send.session.start'")).rows[0].n;
}

describe("dayKey", () => {
  it("is the calendar day in the founder's time zone", () => {
    // 2026-12-08 05:00 UTC is still the 7th in Los Angeles.
    expect(dayKey(Date.parse("2026-12-08T05:00:00Z"), "America/Los_Angeles")).toBe("2026-12-07");
    expect(dayKey(Date.parse("2026-12-08T05:00:00Z"), "UTC")).toBe("2026-12-08");
  });
});

describe("startSendSession refusals", () => {
  it("without the founder's click", async () => {
    rig = await mailRig();
    const r = await startSendSession(rig.db, rig.ctx, input(rig, { clicked: false }));
    expect(r).toEqual({ ok: false, code: "no_click", message: "Press Start sending to send today's emails." });
    expect(rig.fake.callCount("getProfile")).toBe(0);
    expect(await audits(rig)).toBe(0);
  });

  it("when another device holds the sending lock, naming it", async () => {
    rig = await mailRig();
    const r = await startSendSession(rig.db, rig.ctx, input(rig, { lease: lease("desk", rig.clock.now) }));
    expect(r).toEqual({ ok: false, code: "lock_elsewhere", message: "Sending is on Desk computer. Move it here first." });
    expect(rig.fake.callCount("getProfile")).toBe(0);
  });

  it("when no device holds the lock yet", async () => {
    rig = await mailRig();
    const r = await startSendSession(rig.db, rig.ctx, input(rig, { lease: null }));
    expect(r).toEqual({ ok: false, code: "lock_elsewhere", message: "Sending is not on this device yet. Move it here first." });
  });

  it("when the mailbox isn't connected", async () => {
    rig = await mailRig();
    const r = await startSendSession(rig.db, rig.ctx, input(rig, { mailboxId: "00000000-0000-0000-0000-000000000000" }));
    expect(r).toEqual({ ok: false, code: "not_connected", message: "Connect Gmail first." });
  });

  it("without a token, or with one about to expire", async () => {
    rig = await mailRig();
    const none = await startSendSession(rig.db, rig.ctx, input(rig, { token: null }));
    expect(none).toEqual({ ok: false, code: "token_expiring", message: "Click Keep sending to renew Google access." });
    const soon = gmailToken(rig.clock.now, { expiresAtMs: rig.clock.now + RENEW_BEFORE_MS });
    const r = await startSendSession(rig.db, rig.ctx, input(rig, { token: soon }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("token_expiring");
    expect(rig.fake.callCount("getProfile")).toBe(0);
  });

  it("a token one minute past the renewal line is still fine", async () => {
    rig = await mailRig();
    const ok = gmailToken(rig.clock.now, { expiresAtMs: rig.clock.now + RENEW_BEFORE_MS + MIN });
    rig.token = ok;
    const r = await startSendSession(rig.db, rig.ctx, input(rig, { token: ok }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.session.untilMs).toBe(rig.clock.now + MIN);
  });

  it("Gmail says access ended: pauses the mailbox needs_sign_in (EM-22)", async () => {
    rig = await mailRig();
    rig.fake.revoke();
    const r = await startSendSession(rig.db, rig.ctx, input(rig));
    expect(r).toEqual({ ok: false, code: "needs_sign_in", message: "Google access ended. Reconnect Gmail to start sending." });
    expect((await getMailbox(rig.db, rig.mailboxId))?.pausedReason).toBe("needs_sign_in");
    expect(await audits(rig)).toBe(0);
  });

  it("a Workspace admin blocks the app: pauses admin_blocked", async () => {
    rig = await mailRig();
    rig.fake.failNext("getProfile", { status: 403, body: { error: { code: 403, errors: [{ reason: "domainPolicy" }] } } });
    const r = await startSendSession(rig.db, rig.ctx, input(rig));
    expect(r).toEqual({
      ok: false,
      code: "admin_blocked",
      message: "Your Google Workspace admin blocks this app from Gmail. Ask them to trust it.",
    });
    expect((await getMailbox(rig.db, rig.mailboxId))?.pausedReason).toBe("admin_blocked");
  });

  it("Gmail can't be reached: nothing paused, try again", async () => {
    rig = await mailRig();
    rig.fake.failNext("getProfile", { status: 503 });
    const r = await startSendSession(rig.db, rig.ctx, input(rig));
    expect(r).toEqual({ ok: false, code: "gmail_unreachable", message: "Couldn't reach Gmail. Try again in a minute." });
    expect((await getMailbox(rig.db, rig.mailboxId))?.pausedReason).toBeNull();
  });

  it("the adapter's own expiry check maps to Keep sending", async () => {
    rig = await mailRig();
    // needsRenewal passes for the input token, but the adapter's token has already expired.
    const fresh = rig.token;
    rig.token = gmailToken(rig.clock.now, { expiresAtMs: rig.clock.now - 1 });
    const r = await startSendSession(rig.db, rig.ctx, input(rig, { token: fresh }));
    expect(r).toEqual({ ok: false, code: "token_expiring", message: "Click Keep sending to renew Google access." });
  });

  it("signed in with a different Google account", async () => {
    rig = await mailRig();
    rig.fake.failNext("getProfile", { status: 200, body: { emailAddress: "other@example.com", historyId: "1", messagesTotal: 0 } });
    const r = await startSendSession(rig.db, rig.ctx, input(rig));
    expect(r).toEqual({ ok: false, code: "wrong_account", message: `Sign in with ${FOUNDER} to send from it.` });
  });

  it("a paused mailbox must be reconnected first", async () => {
    rig = await mailRig();
    await pauseMailbox(rig.db, rig.mailboxId, "scope_missing");
    const r = await startSendSession(rig.db, rig.ctx, input(rig));
    expect(r).toEqual({ ok: false, code: "needs_sign_in", message: "Reconnect Gmail to start sending." });
    expect(await audits(rig)).toBe(0);
  });
});

describe("startSendSession success", () => {
  it("ends 55 minutes after the click, or 5 minutes before the token, whichever is first", async () => {
    rig = await mailRig();
    const r = await startSendSession(rig.db, rig.ctx, input(rig));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(SESSION_MAX_MS).toBe(55 * MIN);
    expect(r.session.untilMs).toBe(rig.clock.now + 55 * MIN);
    expect(r.session.startedAtMs).toBe(rig.clock.now);
    expect(r.session.deviceId).toBe("laptop");
    expect(r.session.dayKey).toBe("2026-12-07");
    expect(r.session.id).toMatch(/^ss_[0-9a-z]+_[0-9a-f]{16}$/);
    expect(await audits(rig)).toBe(1);

    const short = gmailToken(rig.clock.now, { expiresAtMs: rig.clock.now + 30 * MIN });
    rig.token = short;
    const r2 = await startSendSession(rig.db, rig.ctx, input(rig, { token: short }));
    if (!r2.ok) throw new Error(r2.message);
    expect(r2.session.untilMs).toBe(rig.clock.now + 25 * MIN);
    expect(r2.session.id).not.toBe(r.session.id);
    expect(await audits(rig)).toBe(2);
  });
});

describe("sessionAllows", () => {
  const T = Date.parse("2026-12-07T17:00:00.000Z");
  const session: SendSession = { id: "ss_x", deviceId: "laptop", startedAtMs: T, untilMs: T + 55 * MIN, dayKey: "2026-12-07" };
  const token = gmailToken(T);
  const o = (nowMs: number) => ({ nowMs, zone: ZONE });

  it("allows a send inside today's session", () => {
    expect(sessionAllows(session, token, o(T + MIN))).toEqual({ ok: true });
  });
  it("needs Start sending with no session or yesterday's", () => {
    expect(sessionAllows(null, token, o(T))).toEqual({ ok: false, code: "START_SENDING", message: "Press Start sending" });
    expect(sessionAllows({ ...session, dayKey: "2026-12-06" }, token, o(T))).toEqual({ ok: false, code: "START_SENDING", message: "Press Start sending" });
  });
  it("needs Keep sending at the session end, without a token, or near token expiry", () => {
    const keep = { ok: false, code: "KEEP_SENDING", message: "Click Keep sending" };
    expect(sessionAllows(session, token, o(T + 55 * MIN))).toEqual(keep);
    expect(sessionAllows(session, token, o(T + 55 * MIN - 1))).toEqual({ ok: true });
    expect(sessionAllows(session, null, o(T))).toEqual(keep);
    expect(sessionAllows(session, gmailToken(T, { expiresAtMs: T + RENEW_BEFORE_MS }), o(T))).toEqual(keep);
  });
});
