// BP-11 tests-first (tests-ahead draft, D441): the manual path (F-S4-01 Must, GC-D7, D440).
// Step path without new enum values: approved and due -> to_paste ("Copy email") -> pasted
// (copied) -> marked_sent ("Mark sent", time stored). "They replied" stores a manual reply and
// cancels the account's unsent steps. Copied text always carries the full footer.
//
// Module API these tests fix (BP-11):
//   @/lib/manual/actions  copyEmail(db, ctx, { stepId, idempotencyId, nowMs }) -> ActionResult<{ subject, text }>
//                         markSent(db, ctx, { stepId, idempotencyId, nowMs })
//                         theyReplied(db, ctx, { stepId, text, idempotencyId, nowMs })
//                         answerReplyCheck(db, ctx, { answer: "none_yet", idempotencyId, nowMs })
//                         replyCheckOpen(db, { ws, nowMs }) -> boolean
//                         refreshManualQueue(db, { ws, nowMs }) -> number (approved + due -> to_paste)
//   @/lib/setup/inbox     chooseSendMode(db, ctx, { mode: "gmail" | "manual", idempotencyId })
//   @/lib/suppression/suppress  createSuppressor(db) -> CT-1 Suppressor
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, seedLegalIdentity, ownerCtx, idem, stepStatus, auditCount, count, LEGAL, T0, HOUR, DAY, FOUNDER, type StepSeed } from "../support/outreach";
import { copyEmail, markSent, theyReplied, answerReplyCheck, replyCheckOpen, refreshManualQueue } from "@/lib/manual/actions";
import { chooseSendMode } from "@/lib/setup/inbox";
import { createSuppressor } from "@/lib/suppression/suppress";
import { OPT_OUT_LINE, unsubscribeMailto } from "@/lib/compliance/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function manualWorld(steps: StepSeed[]) {
  const d = await openMemoryDb();
  const ctx = await ownerCtx(d);
  await seedLegalIdentity(d, ctx.ws);
  expect((await chooseSendMode(d, ctx, { mode: "manual", idempotencyId: idem("mode") })).ok).toBe(true);
  const o = await seedOutreach(d, { approve: true, steps });
  return { db: d, ctx, o };
}

describe("BP-11 manual path: Copy email (F-S4-01, GC-D7)", () => {
  it("the copied text carries sender identity, postal address, privacy line, opt-out line and the mailto unsubscribe link", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "the text includes sender identity, postal address, the privacy line, the opt-out line and the unsubscribe link, and no Google Cloud steps were needed"
    const w = await manualWorld([{ status: "to_paste", subject: "Quick question", body: "Hi Dana, saw your onboarding docs. Worth a call?" }]);
    db = w.db;
    const r = await copyEmail(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: T0 });
    expect(r.ok).toBe(true);
    if (!r.ok || !r.data) return;
    expect(r.data.subject).toBe("Quick question");
    const text = r.data.text;
    expect(text).toContain("Hi Dana, saw your onboarding docs. Worth a call?");
    expect(text).toContain(LEGAL.legalEntity);
    expect(text).toContain(LEGAL.postalAddress);
    expect(text).toContain(LEGAL.privacyUrl);
    expect(text).toContain(OPT_OUT_LINE);
    expect(text).toContain(unsubscribeMailto(FOUNDER));
    // The footer comes after the message body, never before it.
    expect(text.indexOf(LEGAL.postalAddress)).toBeGreaterThan(text.indexOf("Worth a call?"));
    // No Google Cloud steps: the manual path never needs a connected mailbox.
    expect(await count(db, "select count(*)::int as n from mailboxes")).toBe(0);
  });

  it("copying moves the step to_paste -> pasted with one audit row; a replay of the same press changes nothing", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Step to_paste → pasted; audit row"
    const w = await manualWorld([{ status: "to_paste" }]);
    db = w.db;
    const key = idem("copy");
    expect((await copyEmail(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: key, nowMs: T0 })).ok).toBe(true);
    expect(await stepStatus(db, w.o.steps[0].id)).toBe("pasted");
    const audits = await auditCount(db, "manual.copy");
    expect(audits).toBe(1);
    await copyEmail(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: key, nowMs: T0 });
    expect(await auditCount(db, "manual.copy")).toBe(1);
  });

  it("an approved manual step becomes to_paste only once it is due, and Copy is refused before then", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "approved and due → `to_paste` (\"Copy email\" shown)"
    const w = await manualWorld([{ dayOffset: 0 }, { dayOffset: 4 }]);
    db = w.db;
    expect(await refreshManualQueue(db, { ws: w.ctx.ws, nowMs: T0 })).toBe(1);
    expect(await stepStatus(db, w.o.steps[0].id)).toBe("to_paste");
    expect(await stepStatus(db, w.o.steps[1].id)).toBe("approved");
    const early = await copyEmail(db, w.ctx, { stepId: w.o.steps[1].id, idempotencyId: idem("copy"), nowMs: T0 });
    expect(early.ok).toBe(false);
    expect(await stepStatus(db, w.o.steps[1].id)).toBe("approved");
  });

  it("with yesterday's manual sends unchecked, Copy is refused with the reason until \"Any replies to these?\" is answered", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "check unanswered: disabled with the reason"
    const w = await manualWorld([{ status: "to_paste" }, { status: "to_paste" }]);
    db = w.db;
    await copyEmail(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: T0 });
    expect((await markSent(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("sent"), nowMs: T0 + HOUR })).ok).toBe(true);
    const nextDay = T0 + DAY;
    expect(await replyCheckOpen(db, { ws: w.ctx.ws, nowMs: nextDay })).toBe(true);
    const blocked = await copyEmail(db, w.ctx, { stepId: w.o.steps[1].id, idempotencyId: idem("copy"), nowMs: nextDay });
    expect(blocked).toMatchObject({ ok: false });
    if (!blocked.ok) expect(blocked.message).toMatch(/any replies/i);
    expect(await stepStatus(db, w.o.steps[1].id)).toBe("to_paste");
    expect((await answerReplyCheck(db, w.ctx, { answer: "none_yet", idempotencyId: idem("check"), nowMs: nextDay })).ok).toBe(true);
    expect(await replyCheckOpen(db, { ws: w.ctx.ws, nowMs: nextDay })).toBe(false);
    expect((await copyEmail(db, w.ctx, { stepId: w.o.steps[1].id, idempotencyId: idem("copy"), nowMs: nextDay })).ok).toBe(true);
  });
});

describe("BP-11 manual path: Mark sent and They replied (F-S4-01)", () => {
  it("Mark sent moves pasted -> marked_sent with its time and an audit row; it is refused before the email was copied", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "the step shows Sent with its time and an audit row"
    const w = await manualWorld([{ status: "to_paste" }, { status: "to_paste" }]);
    db = w.db;
    const notCopied = await markSent(db, w.ctx, { stepId: w.o.steps[1].id, idempotencyId: idem("sent"), nowMs: T0 });
    expect(notCopied.ok).toBe(false);
    await copyEmail(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: T0 });
    expect((await markSent(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("sent"), nowMs: T0 + 5 * 60_000 })).ok).toBe(true);
    const r = await db.query<{ status: string; ms: number }>("select status, (extract(epoch from sent_at) * 1000)::float8 as ms from sequence_steps where id = $1", [
      w.o.steps[0].id,
    ]);
    expect(r.rows[0].status).toBe("marked_sent");
    expect(Number(r.rows[0].ms)).toBe(T0 + 5 * 60_000);
    expect(await auditCount(db, "manual.mark_sent")).toBe(1);
  });

  it("They replied stores a manual reply (body kept apart) and cancels the account's unsent steps", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "a manual reply is stored and the account's unsent steps are cancelled"
    const w = await manualWorld([{ status: "to_paste" }, {}, {}]);
    db = w.db;
    await copyEmail(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: T0 });
    await markSent(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("sent"), nowMs: T0 });
    const r = await theyReplied(db, w.ctx, { stepId: w.o.steps[0].id, text: "Thanks, can we talk Thursday?", idempotencyId: idem("replied"), nowMs: T0 + HOUR });
    expect(r.ok).toBe(true);
    const reply = await db.query<{ source: string; person_id: string; body: string }>(
      "select r.source, r.person_id, b.body_text as body from replies r join reply_bodies b on b.reply_id = r.id",
    );
    expect(reply.rows).toEqual([{ source: "manual", person_id: w.o.people[0].id, body: "Thanks, can we talk Thursday?" }]);
    expect(await stepStatus(db, w.o.steps[0].id)).toBe("marked_sent");
    expect(await stepStatus(db, w.o.steps[1].id)).toBe("cancelled");
    expect(await stepStatus(db, w.o.steps[2].id)).toBe("cancelled");
    expect(await auditCount(db, "manual.replied")).toBe(1);
  });

  it("an empty paste is refused with \"Paste their reply so we can read it\" and nothing changes", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Empty paste: \"Paste their reply so we can read it\""
    const w = await manualWorld([{ status: "to_paste" }, {}]);
    db = w.db;
    await copyEmail(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: T0 });
    await markSent(db, w.ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("sent"), nowMs: T0 });
    const r = await theyReplied(db, w.ctx, { stepId: w.o.steps[0].id, text: "   ", idempotencyId: idem("replied"), nowMs: T0 });
    expect(r).toMatchObject({ ok: false, code: "invalid", message: "Paste their reply so we can read it" });
    expect(await count(db, "select count(*)::int as n from replies")).toBe(0);
    expect(await stepStatus(db, w.o.steps[1].id)).toBe("approved");
  });

  it("choosing \"Copy and send yourself\" stores send mode manual with an audit row", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Send mode = manual; audit row"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    expect((await chooseSendMode(db, ctx, { mode: "manual", idempotencyId: idem("mode") })).ok).toBe(true);
    expect((await db.query<{ m: string }>("select send_mode as m from workspaces where id = $1", [ctx.ws])).rows[0].m).toBe("manual");
    expect(await auditCount(db, "inbox.mode")).toBe(1);
  });
});

describe("BP-11 opt-out cancels copied-but-unsent manual emails (GC-D6, GC-J2, D440)", () => {
  it("suppress() cancels scheduled, preflight, to_paste and pasted steps for that person and leaves sent ones alone", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "an opt-out for a person whose manual email is copied but not marked sent (`pasted`) Then that step is cancelled"
    const w = await manualWorld([{ status: "pasted" }, { status: "to_paste" }, { status: "scheduled" }, { status: "preflight" }, { status: "marked_sent" }]);
    db = w.db;
    await createSuppressor(db).suppress(w.ctx.ws, { email: w.o.people[0].email }, "reply_opt_out");
    for (const i of [0, 1, 2, 3]) expect({ i, s: await stepStatus(db, w.o.steps[i].id) }).toEqual({ i, s: "cancelled" });
    expect(await stepStatus(db, w.o.steps[4].id)).toBe("marked_sent");
    expect(await auditCount(db, "suppression.add")).toBeGreaterThanOrEqual(1);
  });
});
