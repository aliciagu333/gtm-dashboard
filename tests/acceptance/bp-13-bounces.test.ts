// BP-13 acceptance (tests-first, tests-ahead draft): bounces read through the Gmail adapter,
// classified hard/soft, matched to their send; a hard bounce makes the address invalid forever,
// stops the person's steps and suggests another contact (F-S4-16, GC-C3, EM-02, EM-46..48).
//
// Module API these tests fix:
//   @/lib/bounces/classify  parseBounce(raw) -> { status, action, originalMessageId, originalRecipient, finalRecipient, failedRecipients }
//                           classifyBounce(parsed) -> { kind: "hard" | "soft" | "policy" | "delayed"; invalidatesAddress; countsAsBounce; retry: false }
//                           matchBounce(parsed, sends: { id, messageId, to }[]) -> { sendId: string | null; by: string | null }
//   @/lib/bounces/read      bounceSearchQuery(afterMs) -> Gmail search string (Inbox and Spam, mailer-daemon and postmaster)
//                           readBounces(db, ws, { messages: { id, raw, labelIds }[], nowMs }) -> { matched: number; carded: number; skipped: number }
//   @/lib/bounces/record    suggestOtherContact(db, ws, personId) -> { personId, name } | null
//   @/lib/send/can-send  canSend(db, { stepId, nowMs }) (BP-12a)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { HOUR, T0, count, dsn, legacyBounce, seedPerson, seedReadyToSend, seedSends, seedSteps, stepStatuses, wsOf } from "../support/optout";
import { readBounces, bounceSearchQuery } from "@/lib/bounces/read";
import { suggestOtherContact } from "@/lib/bounces/record";
import { canSend } from "../support/optout"; // D472: the gate with the ready world's deps

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const plant = async (d: Db, sql: string, params: unknown[]) => {
  await d.query("set session_replication_role = replica");
  try {
    await d.query(sql, params);
  } finally {
    await d.query("set session_replication_role = origin");
  }
};

describe("BP-13 hard bounce: invalid forever, steps stop, another contact suggested (GC-C3, F-S4-16)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given a hard bounce Then the address is invalid forever, the person's steps stop and another contact is suggested (GC-C3, F-S4-16)."
  it("a 5.1.1 bounce for our send marks the address invalid, stops the person's steps and suggests a colleague", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const s = await seedReadyToSend(d);
    await seedSteps(d, s, ["approved"]);
    await seedPerson(d, { email: "kim@brightwell.example.com", name: "Kim Lee", accountId: s.accountId });
    const [sent] = await seedSends(d, s.mailboxId, 1, T0 - HOUR, { to: s.email, personId: s.personId });
    const r = await readBounces(d, ws, { messages: [{ id: "g1", raw: dsn({ messageId: sent.messageId, to: s.email, status: "5.1.1" }), labelIds: ["INBOX"] }], nowMs: T0 });
    expect(r.matched).toBe(1);
    const person = await d.query<{ email_status: string }>("select email_status from people where id = $1", [s.personId]);
    expect(person.rows[0].email_status).toBe("invalid");
    expect((await stepStatuses(d, s.personId)).filter((x) => x !== "cancelled")).toEqual([]);
    const send = await d.query<{ bounce_kind: string; bounced_at: string | null }>("select bounce_kind, bounced_at from sends where id = $1", [sent.id]);
    expect(send.rows[0]).toMatchObject({ bounce_kind: "hard" });
    expect(send.rows[0].bounced_at).not.toBeNull();
    expect(await suggestOtherContact(d, ws, s.personId)).toMatchObject({ name: "Kim Lee" });
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "Bounced address; queue a send; rejected"
  it("invalid forever: the status cannot go back to valid, and a send queued to it is refused by canSend", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const s = await seedReadyToSend(d);
    const [sent] = await seedSends(d, s.mailboxId, 1, T0 - HOUR, { to: s.email, personId: s.personId });
    await readBounces(d, ws, { messages: [{ id: "g1", raw: dsn({ messageId: sent.messageId, to: s.email, status: "5.1.1" }), labelIds: ["SPAM"] }], nowMs: T0 });
    await expect(d.query("update people set email_status = 'valid' where id = $1", [s.personId])).rejects.toThrow();
    await plant(d, "update sequence_steps set status = 'scheduled' where id = $1", [s.stepId]);
    const r = await canSend(d, { stepId: s.stepId, nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toMatch(/invalid|suppressed/);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "| BOUNCE.suggest |"
  it("with no other contact at the account, there is no suggestion", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const p = await seedPerson(d);
    expect(await suggestOtherContact(d, ws, p.personId)).toBeNull();
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "matched to the send"
  it("a bounce for a send made on another device (row arrived through the backup) still matches by our Message-ID", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const s = await seedReadyToSend(d);
    const [sent] = await seedSends(d, s.mailboxId, 1, T0 - 5 * HOUR, { to: s.email, personId: s.personId });
    await d.query("update sends set device_id = 'other-laptop' where id = $1", [sent.id]).catch(() => undefined);
    const r = await readBounces(d, ws, { messages: [{ id: "g9", raw: dsn({ messageId: sent.messageId, to: "alias@brightwell.example.com", status: "5.1.1" }), labelIds: ["INBOX"] }], nowMs: T0 });
    expect(r).toMatchObject({ matched: 1, carded: 0 });
  });
});

describe("BP-13 bounces are read at each reply check from Inbox and Spam (F-S4-16)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "read from Inbox and Spam through the Gmail adapter at each reply check, matched to the send, hard/soft classified (a 200 is not \"delivered\");"
  it("the bounce search covers mailer-daemon and postmaster in Inbox and Spam, after the given time", () => {
    const q = bounceSearchQuery(T0);
    expect(q).toMatch(/mailer-daemon/i);
    expect(q).toMatch(/postmaster/i);
    expect(q).toMatch(/in:spam|in:anywhere/i);
    expect(q).toMatch(new RegExp(`after:${Math.floor(T0 / 1000)}`));
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "matched to the send"
  it("an unmatched bounce becomes an ops card, never dropped; reading the same message twice changes nothing", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const raw = legacyBounce({ to: "nobody@unknown.example" });
    const r = await readBounces(d, ws, { messages: [{ id: "g2", raw, labelIds: ["INBOX"] }], nowMs: T0 });
    expect(r).toMatchObject({ matched: 0, carded: 1 });
    const again = await readBounces(d, ws, { messages: [{ id: "g2", raw, labelIds: ["INBOX"] }], nowMs: T0 + 60_000 });
    expect(again).toMatchObject({ matched: 0, carded: 0, skipped: 1 });
    expect(await count(d, "select 1 from audit_log where action like 'bounce%'")).toBeGreaterThan(0);
  });
});
