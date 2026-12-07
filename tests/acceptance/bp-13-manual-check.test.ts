// BP-13 acceptance (tests-first, tests-ahead draft): the manual path's daily check becomes
// blocking per item (GC-D7). Built on BP-11's manual path API (tests-ahead/bp-11, D441), extended:
//
// Module API these tests fix:
//   @/lib/manual/jobs     runManualReplyCheckJob(db, { ws, nowMs }) (BP-11) — BP-13: opens one reply_checks row
//                         (kind 'manual') per item marked sent by hand and not yet asked about
//   @/lib/manual/actions  copyEmail(db, ctx, { stepId, idempotencyId, nowMs }) (BP-11; refused with "Any replies…" while open)
//                         replyCheckOpen(db, { ws, nowMs }) (BP-11)
//                         answerReplyCheck(db, ctx, { answer: "none_yet", idempotencyId, nowMs }) (BP-11, whole check)
//                         BP-13 extends it per item: { checkId, answer: "none_yet" | "replied", text?, idempotencyId, nowMs };
//                         "replied" stores the reply and runs the EM-45 keyword net
//   @/lib/setup/inbox     chooseSendMode(db, ctx, { mode: "manual", idempotencyId }) (BP-11)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { HOUR, LEGAL, T0, TS, count, ownerCtx, seedPerson, seedSteps, stepStatuses } from "../support/optout";
import { runManualReplyCheckJob } from "@/lib/manual/jobs";
import { copyEmail, replyCheckOpen, answerReplyCheck } from "@/lib/manual/actions";
import { chooseSendMode } from "@/lib/setup/inbox";
import { createSuppressionChecker } from "@/lib/suppression/check";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
let k = 0;
const idem = (s: string) => `${s}:bp13:${++k}`;

/** One account: 3 emails sent by hand earlier today and one item waiting to be copied. */
async function threeManualSends() {
  const d = (db = await openMemoryDb());
  const p = await seedPerson(d);
  const ctx = ownerCtx(p.ws);
  await d.query(
    "insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months) values ($1, $2, $3, $4, $5)",
    [p.ws, LEGAL.legal_entity, LEGAL.postal_address, LEGAL.privacy_url, LEGAL.retention_months],
  );
  expect((await chooseSendMode(d, ctx, { mode: "manual", idempotencyId: idem("mode") })).ok).toBe(true);
  const ids = await seedSteps(d, p, ["marked_sent", "marked_sent", "marked_sent", "to_paste"]);
  await d.query(`update sequence_steps set sent_at = ${TS(2)} where id = any($1::uuid[])`, [ids.slice(0, 3), T0 - 3 * HOUR]);
  await d.query(
    "insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, 'support onboarding', 'Hi Dana,\n\nOne question.\n\nAvery', 'agent')",
    [p.ws, ids[3]],
  );
  await runManualReplyCheckJob(d, { ws: p.ws, nowMs: T0 });
  return { d, p, ctx, copyStep: ids[3] };
}
const openChecks = (d: Db) => d.query<{ id: string }>("select id from reply_checks where answered_at is null order by id");

describe("BP-13 manual path daily check (GC-D7)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given 3 manual sends with today's check unanswered Then Copy is disabled and the check shows first (GC-D7)."
  it("3 manual sends with today's check unanswered: one open check per item, and Copy is refused for that account", async () => {
    const { d, p, ctx, copyStep } = await threeManualSends();
    expect((await openChecks(d)).rows.length).toBe(3);
    expect(await replyCheckOpen(d, { ws: p.ws, nowMs: T0 })).toBe(true);
    const r = await copyEmail(d, ctx, { stepId: copyStep, idempotencyId: idem("copy"), nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/any replies|did anyone reply/i);
    expect(await stepStatuses(d, p.personId)).toEqual(["marked_sent", "marked_sent", "marked_sent", "to_paste"]);
    // Running the job again the same day opens nothing new.
    await runManualReplyCheckJob(d, { ws: p.ws, nowMs: T0 + HOUR });
    expect((await openChecks(d)).rows.length).toBe(3);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Manual path daily check (GC-D7): \"Did anyone reply or ask you to stop?\" per item, blocking all sends to that account until answered"
  it("answering 'No' per item keeps Copy blocked until the last one; then Copy works and every answer is audited", async () => {
    const { d, p, ctx, copyStep } = await threeManualSends();
    const checks = (await openChecks(d)).rows;
    const audit0 = await count(d, "select 1 from audit_log");
    for (const [i, c] of checks.entries()) {
      expect((await answerReplyCheck(d, ctx, { checkId: c.id, answer: "none_yet", idempotencyId: idem("a"), nowMs: T0 })).ok).toBe(true);
      expect(await replyCheckOpen(d, { ws: p.ws, nowMs: T0 })).toBe(i < checks.length - 1);
    }
    expect(await count(d, "select 1 from audit_log")).toBe(audit0 + 3);
    const r = await copyEmail(d, ctx, { stepId: copyStep, idempotencyId: idem("copy"), nowMs: T0 });
    expect(r.ok).toBe(true);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "| MANUAL.check |"
  it("'Yes, paste it' with a stop request captures the reply, suppresses the person and cancels the waiting item", async () => {
    const { d, p, ctx } = await threeManualSends();
    const [c] = (await openChecks(d)).rows;
    const r = await answerReplyCheck(d, ctx, { checkId: c.id, answer: "replied", text: "Please take me off your list.", idempotencyId: idem("y"), nowMs: T0 });
    expect(r.ok).toBe(true);
    expect(await count(d, "select 1 from replies where person_id = $1", [p.personId])).toBe(1);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);
    expect(await stepStatuses(d, p.personId)).toEqual(["marked_sent", "marked_sent", "marked_sent", "cancelled"]);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "| MANUAL.check |"
  it("an empty 'Yes, paste it' is refused and leaves the check open; a non-Owner is refused", async () => {
    const { d, p, ctx } = await threeManualSends();
    const [c] = (await openChecks(d)).rows;
    expect((await answerReplyCheck(d, ctx, { checkId: c.id, answer: "replied", text: "   ", idempotencyId: idem("e"), nowMs: T0 })).ok).toBe(false);
    const viewer = await answerReplyCheck(d, { role: "viewer", ws: p.ws, actorId: null }, { checkId: c.id, answer: "none_yet", idempotencyId: idem("v"), nowMs: T0 });
    expect(viewer.ok).toBe(false);
    expect((await openChecks(d)).rows.length).toBe(3);
  });
});
