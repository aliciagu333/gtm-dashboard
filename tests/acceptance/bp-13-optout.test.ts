// BP-13 acceptance (tests-first, tests-ahead draft): every opt-out suppresses at once and cancels
// everything queued to that person (GC-D1, GC-D2, GC-D3, GC-D4, GC-D5, GC-C4, F-S4-05, F-S4-06).
//
// Module API these tests fix (builder adapts names, never expectations; listed in docs/build-log/BP-13.md):
//   @/lib/suppression/suppress  createSuppressor(db, deps?: { drive?: DriveTransport }): Suppressor (BP-11 home, BP-13 extends:
//                               cancels approved/scheduled/preflight/to_paste/pasted/blocked steps, audit row, Drive file)
//   @/lib/suppression/check     createSuppressionChecker(db): SuppressionChecker (BP-05a)
//   @/lib/optout/inbound        handleReplyText(db, ws, { personId, channel: "email" | "linkedin", text, subject?, receivedAtMs })
//                               -> { suppressed: boolean; reason: SuppressionReason | null; wrongPerson: boolean }
//                               (the EM-45 code keyword net, run on every email reply at the reply check and on every
//                               pasted LinkedIn "They replied", before BP-15 triage)
//   @/lib/optout/confirm        runOptOutConfirmation(db, ws, nowMs) -> { checked: number; leftovers: number; blocked: boolean; alerted: boolean }
//   @/lib/optout/wrong-person   pauseForWrongPerson(db, ws, personId, nowMs), onAskForOwnerSent(db, ws, personId, nowMs),
//                               wrongPersonSweep(db, ws, nowMs) -> { added: number }
//   @/lib/send/can-send      canSend(db, { stepId, nowMs }) -> { ok: true } | { ok: false; code: string; reason: string } (BP-12a)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, HOUR, T0, count, seedPerson, seedReadyToSend, seedSteps, stepStatuses } from "../support/optout";
import { createSuppressor } from "@/lib/suppression/suppress";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { handleReplyText } from "@/lib/optout/inbound";
import { runOptOutConfirmation } from "@/lib/optout/confirm";
import { pauseForWrongPerson, onAskForOwnerSent, wrongPersonSweep } from "@/lib/optout/wrong-person";
import { canSend } from "../support/optout"; // D472: the gate with the ready world's deps

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const open = async () => (db = await openMemoryDb());
/** Plant a state the product must never create itself, with triggers off (a test-only fault). */
async function plant(d: Db, sql: string, params: unknown[]): Promise<void> {
  await d.query("set session_replication_role = replica");
  try {
    await d.query(sql, params);
  } finally {
    await d.query("set session_replication_role = origin");
  }
}

describe("BP-13 opt-out by reply cancels everything (GC-D1, F-S4-05)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given 3 steps queued to a person When they reply STOP Then they are suppressed and all 3 steps are cancelled at the next reply check"
  it("a STOP reply suppresses the person and cancels all 3 queued steps; a sent step stays sent", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["sent", "scheduled", "approved", "preflight"]);
    const r = await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", text: "STOP", receivedAtMs: T0 });
    expect(r.suppressed).toBe(true);
    expect(r.reason).toBe("reply_opt_out");
    expect(await stepStatuses(d, p.personId)).toEqual(["sent", "cancelled", "cancelled", "cancelled"]);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);
    expect(await count(d, "select 1 from opt_out_events where person_id = $1", [p.personId])).toBe(1);
    expect(await count(d, "select 1 from audit_log where action like 'suppress%'")).toBeGreaterThan(0);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "cancels queued, scheduled, preflight, to_paste and pasted items;"
  it("suppress() cancels scheduled, preflight, to_paste, pasted and held steps, in every channel", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled", "preflight", "to_paste", "pasted", "blocked", "approved"]);
    await seedSteps(d, p, ["to_paste"], "linkedin_message");
    await createSuppressor(d).suppress(p.ws, { email: p.email }, "dnc_manual");
    const left = await d.query<{ status: string }>("select status from sequence_steps where person_id = $1 and status <> 'cancelled'", [p.personId]);
    expect(left.rows).toEqual([]);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Given a \"not interested\" reply Then the person is suppressed and no draft is offered (GC-D2)."
  it("'not interested' is suppressed exactly like unsubscribe, with no closing note offered", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled", "approved"]);
    const r = await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", text: "Thanks, but we're not interested.", receivedAtMs: T0 });
    expect(r.suppressed).toBe(true);
    expect(r.reason).toBe("not_interested");
    expect(await stepStatuses(d, p.personId)).toEqual(["cancelled", "cancelled"]);
    expect(await count(d, "select 1 from reply_drafts")).toBe(0);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Given a pasted LinkedIn reply saying \"stop contacting me\" Then the person is suppressed at once and their LinkedIn and email steps are cancelled (GC-D1, EM-45)."
  it("a pasted LinkedIn 'stop contacting me' suppresses at once and cancels LinkedIn and email steps", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled"], "email");
    await seedSteps(d, p, ["to_paste"], "linkedin_message");
    const r = await handleReplyText(d, p.ws, { personId: p.personId, channel: "linkedin", text: "Please stop contacting me.", receivedAtMs: T0 });
    expect(r.suppressed).toBe(true);
    expect(await stepStatuses(d, p.personId)).toEqual(["cancelled", "cancelled"]);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);
  });
});

describe("BP-13 suppression is checked at research, draft and send (GC-D3, F-S4-06)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given a suppressed email When a draft is inserted, research is requested or a send is due Then each is refused (GC-D3, F-S4-06)."
  it("a draft step for a suppressed email cannot be inserted", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await createSuppressor(d).suppress(p.ws, { email: p.email }, "unsubscribe_link");
    await expect(seedSteps(d, p, ["draft"])).rejects.toThrow();
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Suppression is checked before research, before drafting and at send"
  it("the research gate (is_suppressed on the account domain or the person) refuses a suppressed domain added on the list screen", async () => {
    const d = await open();
    const p = await seedPerson(d, { email: "sam@optedout.example" });
    await createSuppressor(d).suppress(p.ws, { domain: "OptedOut.example " }, "dnc_manual");
    const c = createSuppressionChecker(d);
    expect(await c.isSuppressed(p.ws, { domain: "optedout.example" })).toBe(true);
    expect(await c.isSuppressed(p.ws, { email: p.email })).toBe(true);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Given a suppressed email When a draft is inserted, research is requested or a send is due Then each is refused"
  it("a due send passes canSend until the person is suppressed, then is refused with code suppressed", async () => {
    const d = await open();
    const s = await seedReadyToSend(d);
    expect(await canSend(d, { stepId: s.stepId, nowMs: T0 })).toEqual({ ok: true }); // control: the fixture is ready
    await createSuppressor(d).suppress(s.ws, { email: s.email }, "reply_opt_out");
    // An opt-out arriving between reservation and hand-off: the step is still scheduled when the
    // gate runs (planted with triggers off), so only the send-time suppression check can stop it.
    await plant(d, "update sequence_steps set status = 'scheduled' where id = $1", [s.stepId]);
    const r = await canSend(d, { stepId: s.stepId, nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("suppressed");
  });
});

describe("BP-13 no role removes an opt-out (GC-D4)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given an Owner deleting a suppression row, or re-labelling an unsubscribe reply as interested Then the deletion is denied and the suppression stays (GC-D4)."
  it("DELETE, UPDATE and TRUNCATE on suppression_global are refused; the row stays", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await createSuppressor(d).suppress(p.ws, { email: p.email }, "unsubscribe_link");
    await expect(d.query("delete from suppression_global")).rejects.toThrow();
    await expect(d.query("update suppression_global set reason = 'import'")).rejects.toThrow();
    await expect(d.query("truncate suppression_global")).rejects.toThrow();
    expect(await count(d, "select 1 from suppression_global")).toBe(1);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "re-labelling can add, never remove"
  it("re-labelling an unsubscribe reply as interested keeps the suppression; re-labelling to not_interested adds one", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", text: "unsubscribe", receivedAtMs: T0 });
    const reply = await d.query<{ id: string }>(
      "insert into replies (workspace_id, person_id, intent, intent_by, status, gmail_message_id, thread_id, from_address, received_at) values ($1, $2, 'unsubscribe', 'code', 'captured', gen_random_uuid()::text, gen_random_uuid()::text, (select email from people where id = $2), now()) returning id",
      [p.ws, p.personId],
    );
    // The re-label itself may be allowed or refused; either way the suppression must stay.
    await d.query("update replies set intent = 'interested' where id = $1", [reply.rows[0].id]).catch(() => undefined);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);

    const q = await seedPerson(d, { email: "lee@other.example", name: "Lee Park" });
    const r2 = await d.query<{ id: string }>(
      "insert into replies (workspace_id, person_id, intent, intent_by, status, gmail_message_id, thread_id, from_address, received_at) values ($1, $2, 'interested', 'model', 'captured', gen_random_uuid()::text, gen_random_uuid()::text, (select email from people where id = $2), now()) returning id",
      [q.ws, q.personId],
    );
    await d.query("update replies set intent = 'not_interested' where id = $1", [r2.rows[0].id]);
    expect(await createSuppressionChecker(d).isSuppressed(q.ws, { email: q.email })).toBe(true);
  });
});

describe("BP-13 48 h confirmation job (GC-D5, F-S4-05)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given a leftover held item to a suppressed person When the 48 h check runs Then the workspace's sending blocks and an alert fires (GC-D5, F-S4-05)."
  it("a planted leftover held item blocks the workspace's sending and fires an alert", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled"]);
    await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", text: "remove me", receivedAtMs: T0 });
    // Plant a leftover the cancellation missed (e.g. written by another tab after it ran).
    await plant(d, "update sequence_steps set status = 'blocked' where person_id = $1", [p.personId]);
    expect(await count(d, "select 1 from sequence_steps where person_id = $1 and status = 'blocked'", [p.personId])).toBe(1);
    const r = await runOptOutConfirmation(d, p.ws, T0 + 48 * HOUR);
    expect(r.leftovers).toBeGreaterThan(0);
    expect(r.blocked).toBe(true);
    expect(r.alerted).toBe(true);
    const ws = await d.query<{ paused_at: string | null }>("select paused_at from workspaces where id = $1", [p.ws]);
    expect(ws.rows[0].paused_at).not.toBeNull();
    const ev = await d.query<{ leftover_found: boolean; confirmed_at: string | null }>("select leftover_found, confirmed_at from opt_out_events where person_id = $1", [p.personId]);
    expect(ev.rows[0].leftover_found).toBe(true);
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "48h is a confirmation, not the deadline. A job checks no item to that person remains in any workspace and logs it."
  it("with nothing left, the check confirms and logs; sending is not blocked; it does not run before 48 h", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled"]);
    await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", text: "unsubscribe", receivedAtMs: T0 });
    const early = await runOptOutConfirmation(d, p.ws, T0 + 47 * HOUR);
    expect(early.checked).toBe(0);
    const r = await runOptOutConfirmation(d, p.ws, T0 + 48 * HOUR);
    expect(r).toMatchObject({ checked: 1, leftovers: 0, blocked: false, alerted: false });
    const ev = await d.query<{ confirmed_at: string | null; leftover_found: boolean }>("select confirmed_at, leftover_found from opt_out_events where person_id = $1", [p.personId]);
    expect(ev.rows[0].confirmed_at).not.toBeNull();
    expect(ev.rows[0].leftover_found).toBe(false);
    const ws = await d.query<{ paused_at: string | null }>("select paused_at from workspaces where id = $1", [p.ws]);
    expect(ws.rows[0].paused_at).toBeNull();
  });
});

describe("BP-13 wrong person goes on the do-not-contact list (GC-C4)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given a wrong-person reply When the ask-for-owner reply is sent, or 48 h pass Then the contact is on the do-not-contact list and no further step to them is scheduled (GC-C4)."
  it("steps pause at once; the ask-for-owner reply puts the contact on workspace_dnc, not the opt-out list", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled", "approved"]);
    await pauseForWrongPerson(d, p.ws, p.personId, T0);
    expect((await stepStatuses(d, p.personId)).every((s) => s !== "scheduled" && s !== "approved")).toBe(true);
    expect(await count(d, "select 1 from workspace_dnc")).toBe(0);
    await onAskForOwnerSent(d, p.ws, p.personId, T0 + HOUR);
    expect(await count(d, "select 1 from workspace_dnc where workspace_id = $1", [p.ws])).toBe(1);
    expect(await count(d, "select 1 from suppression_global")).toBe(0); // separate from the opt-out list (D101)
    expect(await count(d, "select 1 from sequence_steps where person_id = $1 and status in ('scheduled','approved','preflight')", [p.personId])).toBe(0);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "the contact goes on the workspace do-not-contact list (separate from opt-outs) when the ask-for-owner reply goes out or after 48 h, whichever first (reply itself is BP-15)."
  it("with no ask-for-owner reply, the contact is added after 48 h, not before", async () => {
    const d = await open();
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled"]);
    await pauseForWrongPerson(d, p.ws, p.personId, T0);
    expect((await wrongPersonSweep(d, p.ws, T0 + 47 * HOUR)).added).toBe(0);
    expect((await wrongPersonSweep(d, p.ws, T0 + 48 * HOUR)).added).toBe(1);
    expect(await count(d, "select 1 from workspace_dnc")).toBe(1);
    // Whichever is first: a later ask-for-owner reply adds no second row.
    await onAskForOwnerSent(d, p.ws, p.personId, T0 + 2 * DAY);
    expect(await count(d, "select 1 from workspace_dnc")).toBe(1);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Given a wrong-person reply When the ask-for-owner reply is sent, or 48 h pass Then the contact is on the do-not-contact list and no further step to them is scheduled (GC-C4)."
  it("a wrong person on a shared domain blocks only that contact, not their colleague or the domain", async () => {
    const d = await open();
    const p = await seedPerson(d, { email: "jo@shared.example" });
    const q = await seedPerson(d, { email: "kim@shared.example", name: "Kim Lee", accountId: p.accountId });
    await seedSteps(d, q, ["scheduled"]);
    await pauseForWrongPerson(d, p.ws, p.personId, T0);
    await onAskForOwnerSent(d, p.ws, p.personId, T0 + HOUR);
    expect(await stepStatuses(d, q.personId)).toEqual(["scheduled"]);
    const kinds = await d.query<{ kind: string }>("select kind from workspace_dnc");
    expect(kinds.rows.map((r) => r.kind)).not.toContain("domain");
  });
});
