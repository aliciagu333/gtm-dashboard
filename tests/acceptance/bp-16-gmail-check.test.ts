// BP-16 acceptance: booking capture runs inside BP-03e's Gmail check (no extra polling, no new
// scope), so a booking stops the sequence while the app is open, and a booking that arrived
// while the app was closed is captured by the fresh check every send runs first (EM-69).
// Uses the real Gmail adapter against the in-browser fake Gmail (src/fakes/gmail.ts).
import { describe, expect, it, afterEach } from "vitest";
import { mailRig, gmailToken, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, type MailRig } from "../support/mail";
import { seedSequence, stepStatuses, accountStatus, count } from "../support/booking-seed";
import { bookingEmail, DAY } from "../support/booking";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { startSendSession } from "@/lib/send/session";
import { queueSend, processSend } from "@/lib/send/outbox";
import { SCOPE } from "@/lib/auth/scopes";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

/** Put a generated booking email into the fake mailbox, as the tool's mail server would. */
function deliverBooking(r: MailRig, m: ReturnType<typeof bookingEmail>) {
  return r.fake.deliver({
    from: m.headers.from,
    subject: m.headers.subject,
    body: m.bodyText,
    headers: Object.fromEntries(Object.entries(m.headers).filter(([k]) => k !== "from" && k !== "subject")),
    calendar: m.attachments?.[0]?.data,
    atMs: m.internalDateMs,
  });
}

describe("capture inside the Gmail check (F-S5-10, GC-C3)", () => {
  // @spec: prompts/BP-16-booking.md "Capture inside the BP-03e Gmail check (no extra polling): sender domain AND DKIM pass"
  it("a new-booking email delivered while the app is open becomes a meeting at the next check; the sequence stops; nothing is sent", async () => {
    rig = await mailRig();
    const s = await seedSequence(rig.db, { domain: "brightwell.example.com" });
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    rig.clock.now += MIN;
    deliverBooking(rig, bookingEmail({ tool: "calendly", kind: "new", uid: "open-1", startMs: rig.clock.now + 3 * DAY, invitee: s.email, receivedMs: rig.clock.now }));
    rig.clock.now += MIN;
    const r = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.ok).toBe(true);
    expect(await count(rig.db, "select * from meetings where external_id = 'open-1' and status = 'booked'")).toBe(1);
    expect(await stepStatuses(rig.db, s)).toEqual(["sent", "cancelled", "cancelled"]);
    expect(await accountStatus(rig.db, s.accountId)).toBe("meeting");
    expect(rig.fake.sendCount()).toBe(0);
  });

  // @spec: prompts/BP-16-booking.md "Every send already runs a fresh Gmail check first (EM-69), so a booking made while the app was closed stops the sequence before any further email goes out."
  it("a booking that arrived while the app was closed cancels the due send in the check before it, and Gmail is never asked to send", async () => {
    rig = await mailRig();
    const s = await seedSequence(rig.db, { domain: "example.com", steps: 1 });
    expect(s.email).toBe(TEST_RECIPIENT);
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    deliverBooking(rig, bookingEmail({ tool: "cal_com", kind: "new", uid: "closed-1", startMs: rig.clock.now + 2 * DAY, invitee: s.email, receivedMs: rig.clock.now + MIN }));
    rig.clock.now += 2 * 60 * MIN;
    rig.token = gmailToken(rig.clock.now); // the founder's click renews Google access after the app was closed
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Following up", text: "Hi Dana", sendKey: "bp16:due" }, { nowMs: rig.clock.now });
    const session = await startSendSession(rig.db, rig.ctx, {
      clicked: true,
      token: rig.token,
      lease: { deviceId: "laptop", deviceName: "laptop", heartbeatAtMs: rig.clock.now },
      deviceId: "laptop",
      nowMs: rig.clock.now,
      zone: ZONE,
      gmail: rig.gmail,
      mailboxId: rig.mailboxId,
    });
    if (!session.ok) throw new Error(session.message);
    const out = await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: session.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    expect(out.result).toBe("cancelled");
    expect(await count(rig.db, "select * from meetings where external_id = 'closed-1'")).toBe(1);
    expect(rig.fake.sendCount()).toBe(0);
  });

  // @spec: prompts/BP-16-booking.md "bookings are read from the booking tool's confirmation, cancellation and reschedule emails in the founder's Gmail, during the same Gmail check that finds replies (BP-03e; gmail.readonly, no new scope)"
  it("needs no scope beyond gmail.readonly, and stores nothing from the rest of the inbox", async () => {
    rig = await mailRig();
    expect(rig.token.scopes).toContain(SCOPE.gmailReadonly);
    await seedSequence(rig.db, { domain: "brightwell.example.com" });
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    rig.fake.deliver({ from: "News <news@shop.example.net>", subject: "Our winter sale", body: "50% off" });
    rig.clock.now += MIN;
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(await count(rig.db, "select * from booking_emails")).toBe(0);
    expect(await count(rig.db, "select * from meeting_suggestions")).toBe(0);
    expect(await count(rig.db, "select * from meetings")).toBe(0);
  });
});
