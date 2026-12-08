// BP-14 LI.mark_sent and LI.they_replied: Mark sent (human only) moves the step to marked_sent,
// logs it, doesn't count toward the email cap, and a first LinkedIn touch moves the account
// approved → in_sequence once (D169). A pasted reply is a founder-input reply that stops the
// account's steps and passes the STOP keyword net first (EM-45, D490): the same code net as email,
// BP-11's detectOptOut (@/lib/compliance/optout), with no model call.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedLinkedIn, ownerCtx, idem, stepStatus, accountStatus, liActions, auditCount, T0 } from "../support/linkedin";
import { markCopied, linkedinMarkSent as markSent, linkedinTheyReplied as theyReplied } from "@/lib/linkedin/actions";
import { linkedinToSend } from "@/lib/linkedin/list";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { detectOptOut } from "../support/bp14-upstream"; // BP-11 by path until it merges (D494)

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("LI.mark_sent", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "step marked_sent, audit"
  it("from to_paste or pasted: step marked_sent, a marked_sent log row, an audit row, and the row leaves the list", async () => {
    db = await openMemoryDb();
    for (const from of ["to_paste", "pasted"] as const) {
      const s = await seedLinkedIn(db, { liStatus: from, domain: `${from.replace("_", "")}.example.com` });
      const before = await auditCount(db);
      const r = await markSent(db, ownerCtx(s.ws), { stepId: s.liSteps[0], idempotencyId: idem("sent"), nowMs: T0 });
      expect({ from, ok: r.ok }).toEqual({ from, ok: true });
      expect(await stepStatus(db, s.liSteps[0])).toBe("marked_sent");
      expect((await liActions(db, s.liSteps[0])).map((x) => x.action)).toContain("marked_sent");
      expect(await auditCount(db)).toBeGreaterThan(before);
      expect((await linkedinToSend(db, s.ws, { nowMs: T0 })).map((i: { stepId: string }) => i.stepId)).not.toContain(s.liSteps[0]);
    }
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Mark sent (founder only)"
  it("is the Owner's only and a replay of the same press is one log row", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "to_paste" });
    const viewer = await markSent(db, { role: "viewer", ws: s.ws, actorId: null }, { stepId: s.liSteps[0], idempotencyId: idem("v"), nowMs: T0 });
    expect(viewer.ok).toBe(false);
    expect(await stepStatus(db, s.liSteps[0])).toBe("to_paste");
    const id = idem("twice");
    await markSent(db, ownerCtx(s.ws), { stepId: s.liSteps[0], idempotencyId: id, nowMs: T0 });
    await markSent(db, ownerCtx(s.ws), { stepId: s.liSteps[0], idempotencyId: id, nowMs: T0 });
    expect((await liActions(db, s.liSteps[0])).filter((x) => x.action === "marked_sent")).toHaveLength(1);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "LinkedIn steps don't count toward the email cap"
  it("doesn't count toward the email cap: no sends row is written for a LinkedIn step", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "to_paste" });
    await markSent(db, ownerCtx(s.ws), { stepId: s.liSteps[0], idempotencyId: idem("cap"), nowMs: T0 });
    const n = await db.query<{ n: number }>("select count(*)::int as n from sends");
    expect(n.rows[0].n).toBe(0);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Given a first LinkedIn touch Mark sent Then the account moves to in_sequence once; a touch that was only copied does not move it (DATA_MODEL §4)"
  it("copy alone leaves the account approved; the first Mark sent moves it to in_sequence; a second keeps it there", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liSteps: 2 });
    await markCopied(db, ownerCtx(s.ws), { stepId: s.liSteps[0], method: "copy_open", idempotencyId: idem("c1"), nowMs: T0 });
    expect(await accountStatus(db, s.accountId)).toBe("approved");
    const r1 = await markSent(db, ownerCtx(s.ws), { stepId: s.liSteps[0], idempotencyId: idem("s1"), nowMs: T0 });
    expect(r1.ok).toBe(true);
    expect(await accountStatus(db, s.accountId)).toBe("in_sequence");
    await db.query("update sequence_steps set status = 'to_paste' where id = $1", [s.liSteps[1]]);
    const r2 = await markSent(db, ownerCtx(s.ws), { stepId: s.liSteps[1], idempotencyId: idem("s2"), nowMs: T0 + 7 * 86_400_000 });
    expect(r2.ok).toBe(true);
    expect(await accountStatus(db, s.accountId)).toBe("in_sequence");
  });
});

describe("LI.they_replied (D490)", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "Given the Owner presses \"They replied\" on a LinkedIn step and pastes the reply Then a founder-input reply row is stored and the account's steps stop (LI.they_replied)"
  it("stores a founder-input reply with its body and stops every unsent step of the account", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "marked_sent", liSteps: 2 });
    await db.query("update sequence_steps set status = 'approved' where id = $1", [s.liSteps[1]]);
    const text = "Thanks Avery, happy to talk on Tuesday.";
    const r = await theyReplied(db, ownerCtx(s.ws), { stepId: s.liSteps[0], text, idempotencyId: idem("reply"), nowMs: T0 });
    expect(r.ok).toBe(true);
    const replies = await db.query<{ id: string; person_id: string; step_id: string; source: string }>("select id, person_id, step_id, source from replies");
    expect(replies.rows).toHaveLength(1);
    expect(replies.rows[0]).toMatchObject({ person_id: s.personId, step_id: s.liSteps[0], source: "founder_input" });
    const body = await db.query<{ n: number }>("select count(*)::int as n from reply_bodies where reply_id = $1", [replies.rows[0].id]);
    expect(body.rows[0].n).toBe(1);
    for (const step of [s.liSteps[1], ...s.emailSteps]) {
      expect({ step, status: await stepStatus(db, step) }).toEqual({ step, status: expect.stringMatching(/^(cancelled|blocked)$/) });
    }
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Given a pasted LinkedIn reply that says \"please remove me\" Then the person is suppressed at once and their email and LinkedIn steps are cancelled (EM-45, GC-D1)"
  it("a pasted 'please remove me' suppresses the person at once and cancels their email and LinkedIn steps", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "marked_sent", liSteps: 2 });
    await db.query("update sequence_steps set status = 'to_paste' where id = $1", [s.liSteps[1]]);
    const r = await theyReplied(db, ownerCtx(s.ws), { stepId: s.liSteps[0], text: "please remove me", idempotencyId: idem("stop"), nowMs: T0 });
    expect(r.ok).toBe(true);
    expect(await createSuppressionChecker(db).isSuppressed(s.ws, { email: s.email })).toBe(true);
    for (const step of [s.liSteps[1], ...s.emailSteps]) {
      expect({ step, status: await stepStatus(db, step) }).toEqual({ step, status: "cancelled" });
    }
  });

  // @spec: prompts/BP-14-linkedin-helper.md "a pasted \"stop\" suppresses at once"
  it("the pasted text goes through the same code net as email replies (detectOptOut), with no model call", async () => {
    db = await openMemoryDb();
    const runsBefore = (await db.query<{ n: number }>("select count(*)::int as n from agent_runs")).rows[0].n;
    const texts = ["STOP", "Please unsubscribe me", "remove me", "Thanks, Tuesday works for me."];
    for (const [i, text] of texts.entries()) {
      const s = await seedLinkedIn(db, { liStatus: "marked_sent", domain: `p${i}.example.com` });
      await theyReplied(db, ownerCtx(s.ws), { stepId: s.liSteps[0], text, idempotencyId: idem("net"), nowMs: T0 });
      const expected = detectOptOut({ subject: "", body: text }).optOut;
      expect({ text, suppressed: await createSuppressionChecker(db).isSuppressed(s.ws, { email: s.email }) }).toEqual({ text, suppressed: expected });
    }
    expect(detectOptOut({ subject: "", body: "STOP" }).optOut).toBe(true);
    const runsAfter = (await db.query<{ n: number }>("select count(*)::int as n from agent_runs")).rows[0].n;
    expect(runsAfter).toBe(runsBefore);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "founder-input reply row, account steps stop"
  it("an empty paste is refused and stores nothing", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "marked_sent" });
    const r = await theyReplied(db, ownerCtx(s.ws), { stepId: s.liSteps[0], text: "   ", idempotencyId: idem("empty"), nowMs: T0 });
    expect(r).toMatchObject({ ok: false, code: "invalid" }); // same refusal as BP-11's manual path
    expect((await db.query<{ n: number }>("select count(*)::int as n from replies")).rows[0].n).toBe(0);
  });
});
