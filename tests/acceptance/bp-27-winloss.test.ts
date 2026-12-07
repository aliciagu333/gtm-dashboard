// BP-27 acceptance (tests-first, tests-ahead draft): the win/loss call prompt (F-S6-16, D603) and
// the objection log (D600). Shown on the deal at decision and again at day 14, auto-marked
// "skipped" at day 30, evaluated when the app opens (a laptop closed for a month shows "skipped" at
// the next open); five questions; only confirmed answers add objection rows (once) and a suggested
// ICP change the Owner applies through BP-04b's rubric editor as a new config version.
//
// Module API these tests fix:
//   @/lib/pipeline/winloss     WINLOSS_QUESTIONS: { key, text }[] (AG-20 PLAYBOOK: why now, alternatives,
//                                what nearly stopped it, who else was involved, what proof mattered)
//                              runWinLossAtOpen(db, ws, nowMs) -> { created, skipped } (one record per decided deal)
//                              winLossPrompt(db, ws, dealId, nowMs) -> { show: boolean, when: "decision" | "day_14" | null }
//                              getWinLoss(db, ws, dealId) -> { status, answers, dueAtMs, suggestion: null | { edit } }
//                              answerWinLoss(db, ctx, { dealId, answers, idempotencyId, nowMs }) -> ActionResult
//                              confirmWinLoss / skipWinLoss(db, ctx, { dealId, idempotencyId, nowMs }) -> ActionResult
//                              applyWinLossToIcp(db, ctx, { dealId }) -> { route, edit } (opens the editor; writes nothing)
//   @/lib/pipeline/objections  listObjections(db, ws) -> { text, seen, sources: ("meeting_outcome" | "winloss")[] }[]
//   BP-04b @/lib/stage/actions saveDefaults(db, ctx, { edit, idempotencyId }); @/lib/stage/config readActiveConfig(db, ws)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, DAY, idem, setUpWorkspace, seedDecidedDeal, seedAccount, seedMeeting, seedKitRow, seedConfirmedOutcome, count, tableDump } from "../support/kit-extras";
import {
  WINLOSS_QUESTIONS, runWinLossAtOpen, winLossPrompt, getWinLoss, answerWinLoss, confirmWinLoss, skipWinLoss, applyWinLossToIcp,
} from "@/lib/pipeline/winloss";
import { listObjections } from "@/lib/pipeline/objections";
import { saveDefaults } from "@/lib/stage/actions";
import { readActiveConfig } from "@/lib/stage/config";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const ANSWERS = {
  why_now: "Their support team doubled after the Series A",
  alternatives: "An internal wiki and a bigger LMS",
  nearly_stopped: "Security review took three weeks",
  who_else: "The CFO and the IT lead",
  proof_mattered: "The ramp-time numbers from a similar team",
};

async function decided(d: Db, o: { decidedAtMs?: number; domain?: string; result?: "won" | "lost" } = {}) {
  const ctx = await setUpWorkspace(d, { stage: "seed" });
  const deal = await seedDecidedDeal(d, ctx.ws, { domain: o.domain ?? "brightwell.example.com", path: ["discovery", "demo", "proposal"], decidedAtMs: o.decidedAtMs ?? T0, result: o.result });
  return { ctx, ...deal };
}

describe("the win/loss prompt (F-S6-16)", () => {
  // @spec: research/AG-20-seed-playbook/PLAYBOOK.md "5 questions: why now, alternatives, what nearly stopped it, who else was involved, what proof mattered"
  it("five questions, in the playbook's order", () => {
    expect(WINLOSS_QUESTIONS.map((q: { key: string }) => q.key)).toEqual(["why_now", "alternatives", "nearly_stopped", "who_else", "proof_mattered"]);
    for (const q of WINLOSS_QUESTIONS) expect(q.text.length).toBeGreaterThan(5);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "Win/loss call prompt (F-S6-16): shown on the deal at decision, again at day 14, auto-marked \"skipped\" at day 30"
  it("shown at decision, again at day 14; a pending record is due at decision + 30 days", async () => {
    db = await openMemoryDb();
    const k = await decided(db);
    await runWinLossAtOpen(db, k.ctx.ws, T0);
    const w = await getWinLoss(db, k.ctx.ws, k.dealId);
    expect(w.status).toBe("pending");
    expect(w.dueAtMs).toBe(T0 + 30 * DAY);
    expect(await winLossPrompt(db, k.ctx.ws, k.dealId, T0)).toMatchObject({ show: true, when: "decision" });
    expect(await winLossPrompt(db, k.ctx.ws, k.dealId, T0 + 14 * DAY)).toMatchObject({ show: true, when: "day_14" });
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "Given every closed deal Then it shows a win/loss record or \"skipped\", including after the app was closed for more than 30 days"
  it("a laptop closed past day 30: the next open marks it skipped, once; a newer deal stays pending", async () => {
    db = await openMemoryDb();
    const old = await decided(db, { decidedAtMs: T0 });
    const recent = await seedDecidedDeal(db, old.ctx.ws, { domain: "harbor.example.com", path: ["discovery"], decidedAtMs: T0 + 40 * DAY, result: "lost" });
    const firstOpen = T0 + 45 * DAY; // app never opened in between
    await runWinLossAtOpen(db, old.ctx.ws, firstOpen);
    await runWinLossAtOpen(db, old.ctx.ws, firstOpen + 1000);
    expect((await getWinLoss(db, old.ctx.ws, old.dealId)).status).toBe("skipped");
    expect((await getWinLoss(db, old.ctx.ws, recent.dealId)).status).toBe("pending");
    expect(await winLossPrompt(db, old.ctx.ws, old.dealId, firstOpen)).toMatchObject({ show: false });
    expect(await count(db, "select 1 from winloss_records")).toBe(2);
    // Every closed deal has a record.
    expect(await count(db, "select 1 from deals d where d.stage in ('won','lost') and not exists (select 1 from winloss_records w where w.deal_id = d.id)")).toBe(0);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "| WINLOSS.answer | Win/loss answers + \"Confirm\" or \"Skip\" | Owner | Deal closed | Answers or skips | Record shows on the deal | Confirmed answers feed criteria and objection log; audit row | – |"
  it("Skip marks it skipped with an audit row and adds no objection", async () => {
    db = await openMemoryDb();
    const k = await decided(db);
    await runWinLossAtOpen(db, k.ctx.ws, T0);
    const audit0 = await count(db, "select 1 from audit_log");
    expect((await skipWinLoss(db, k.ctx, { dealId: k.dealId, idempotencyId: idem("skip"), nowMs: T0 + DAY })).ok).toBe(true);
    expect((await getWinLoss(db, k.ctx.ws, k.dealId)).status).toBe("skipped");
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(await count(db, "select 1 from objections")).toBe(0);
  });
});

describe("confirmed answers feed the objection log and the ICP, never silently (F-S6-16, D603)", () => {
  // @spec: prompts/BP-27-kit-pipeline-extras.md "Win/loss answers feed ICP criteria and the objection log only after the founder confirms them."
  it("answered but not confirmed: no objection row, no criteria change", async () => {
    db = await openMemoryDb();
    const k = await decided(db);
    await runWinLossAtOpen(db, k.ctx.ws, T0);
    const criteria0 = await tableDump(db, "icp_criteria");
    expect((await answerWinLoss(db, k.ctx, { dealId: k.dealId, answers: ANSWERS, idempotencyId: idem("ans"), nowMs: T0 + DAY })).ok).toBe(true);
    expect((await getWinLoss(db, k.ctx.ws, k.dealId)).status).toBe("answered");
    expect(await count(db, "select 1 from objections")).toBe(0);
    expect(await tableDump(db, "icp_criteria")).toBe(criteria0);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "Given a confirmed answer Then it adds objection rows once and never edits criteria without the Owner's save (F-S6-16)."
  it("confirm adds the objection rows once (a second confirm adds none) and leaves the criteria and config version as they were", async () => {
    db = await openMemoryDb();
    const k = await decided(db);
    await runWinLossAtOpen(db, k.ctx.ws, T0);
    const criteria0 = await tableDump(db, "icp_criteria");
    const v0 = (await readActiveConfig(db, k.ctx.ws))!.version;
    await answerWinLoss(db, k.ctx, { dealId: k.dealId, answers: ANSWERS, idempotencyId: idem("ans"), nowMs: T0 + DAY });
    expect((await confirmWinLoss(db, k.ctx, { dealId: k.dealId, idempotencyId: idem("conf"), nowMs: T0 + DAY })).ok).toBe(true);
    await confirmWinLoss(db, k.ctx, { dealId: k.dealId, idempotencyId: idem("conf"), nowMs: T0 + 2 * DAY });
    const rows = (await db.query<{ text: string; source: string; deal_id: string; confirmed_at: string | null }>("select text, source, deal_id, confirmed_at from objections")).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ text: ANSWERS.nearly_stopped, source: "winloss", deal_id: k.dealId });
    expect(rows[0].confirmed_at).toBeTruthy();
    expect((await getWinLoss(db, k.ctx.ws, k.dealId)).status).toBe("confirmed");
    expect(await tableDump(db, "icp_criteria")).toBe(criteria0);
    expect((await readActiveConfig(db, k.ctx.ws))!.version).toBe(v0);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "| WINLOSS.icp | \"Apply to ICP\" on a confirmed answer | Owner | Confirmed answer with a suggestion | Presses it | Opens BP-04b's rubric editor with the change filled in | New config version only after the Owner saves there | – |"
  it("Apply to ICP opens the rubric editor with the change filled in; only the Owner's save there makes a new config version", async () => {
    db = await openMemoryDb();
    const k = await decided(db);
    await runWinLossAtOpen(db, k.ctx.ws, T0);
    await answerWinLoss(db, k.ctx, { dealId: k.dealId, answers: ANSWERS, idempotencyId: idem("ans"), nowMs: T0 + DAY });
    await confirmWinLoss(db, k.ctx, { dealId: k.dealId, idempotencyId: idem("conf"), nowMs: T0 + DAY });
    const w = await getWinLoss(db, k.ctx.ws, k.dealId);
    expect(w.suggestion).toBeTruthy();
    const v0 = (await readActiveConfig(db, k.ctx.ws))!.version;
    const audit0 = await count(db, "select 1 from audit_log");
    const opened = await applyWinLossToIcp(db, k.ctx, { dealId: k.dealId });
    expect(opened.route).toMatch(/settings/);
    expect(opened.edit).toMatchObject({ kind: "criterion" });
    expect((await readActiveConfig(db, k.ctx.ws))!.version).toBe(v0); // opening writes nothing
    expect(await count(db, "select 1 from audit_log")).toBe(audit0);
    expect((await saveDefaults(db, k.ctx, { edit: opened.edit, idempotencyId: idem("save") })).ok).toBe(true);
    expect((await readActiveConfig(db, k.ctx.ws))!.version).toBe(v0 + 1);
  });
});

describe("the objection log (D600): read from BP-17 outcomes, no second capture", () => {
  // @spec: prompts/BP-27-kit-pipeline-extras.md "BP-17's outcome card already stores objections: this prompt reads them and does not add a second capture."
  it("confirmed outcomes' objections appear with \"seen N times\"; unconfirmed ones do not", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { stage: "seed" });
    for (const [i, domain] of ["a.example.com", "b.example.com"].entries()) {
      const acct = await seedAccount(db, ctx.ws, domain, "opportunity");
      const m = await seedMeeting(db, ctx.ws, acct, { startsAtMs: T0 - (i + 1) * DAY });
      await seedKitRow(db, ctx.ws, m, "demo");
      await seedConfirmedOutcome(db, ctx.ws, m, { objections: ["Already use a wiki"], atMs: T0 - (i + 1) * DAY });
    }
    const c = await seedAccount(db, ctx.ws, "c.example.com", "meeting");
    const mc = await seedMeeting(db, ctx.ws, c, { startsAtMs: T0 - DAY });
    await seedConfirmedOutcome(db, ctx.ws, mc, { objections: ["Too expensive"], confirmed: false });
    const log = await listObjections(db, ctx.ws);
    expect(log.find((o: { text: string }) => o.text === "Already use a wiki")).toMatchObject({ seen: 2, sources: ["meeting_outcome"] });
    expect(log.find((o: { text: string }) => o.text === "Too expensive")).toBeUndefined();
  });
});
