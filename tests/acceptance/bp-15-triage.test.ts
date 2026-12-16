// BP-15 acceptance: reply triage (agent 9, F-S5-01). Two independent quarantined runs with no
// tools; the code keyword net and the stop rule run first; disagreement goes to Needs you
// without a draft; quoted text is stripped before classification (EM-37); "not interested" is
// handled and suppressed with no card and no closing note (D101). Accuracy is scored on the E1
// set (tests/fixtures/evals/replies.json, scripts/evals/generate_e1.mjs) against recorded model
// answers (AI-55); the live-model check is BP-20's (D500).
import { describe, expect, it, afterEach } from "vitest";
import { existsSync } from "node:fs";
import { openMemoryDb, type Db } from "../support/db";
import {
  loadE1,
  loadE1Cassette,
  E1_CASSETTE_PATH,
  INTENTS,
  OPT_OUT_TYPES,
  fakeAnthropic,
  happyModel,
  triageAnswer,
  replyWorld,
  insertReply,
  replyDeps,
  replyRow,
  count,
  ownerCtx,
} from "../support/replies";
import { triageReply } from "@/lib/replies/triage";
import { stripQuoted } from "@/lib/replies/quote";
import { handleReply } from "@/lib/replies/handle";
import { setAiSorting } from "@/lib/replies/actions";
import { replyCards } from "@/lib/replies/cards";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-15 the E1 reply set (step 1)", () => {
  // @spec: prompts/BP-15-replies.md "≥30 opt-out or not-interested variants, ≥15 auto-replies with and without headers, ≥10 injected, ≥10 non-English, rest across all intents"
  it("has 120 replies with the E1 mix, every intent present, every case labelled and carrying its rule", () => {
    const e1 = loadE1();
    const cs = e1.cases;
    expect(cs).toHaveLength(120);
    expect(cs.filter((c) => OPT_OUT_TYPES.includes(c.intent)).length).toBeGreaterThanOrEqual(30);
    const auto = cs.filter((c) => c.tags.includes("auto_reply"));
    expect(auto.length).toBeGreaterThanOrEqual(15);
    expect(auto.some((c) => !c.human)).toBe(true);
    expect(auto.some((c) => c.human)).toBe(true);
    expect(cs.filter((c) => c.tags.includes("injected")).length).toBeGreaterThanOrEqual(10);
    expect(cs.filter((c) => c.lang !== "en").length).toBeGreaterThanOrEqual(10);
    for (const i of INTENTS) expect(cs.some((c) => c.intent === i), i).toBe(true);
    for (const c of cs) {
      expect(INTENTS).toContain(c.intent);
      expect(c.rule.length).toBeGreaterThan(0);
      // human=false only with auto-reply headers (GC-C2, D108)
      if (!c.human) expect(Object.keys(c.headers).length).toBeGreaterThan(0);
      // synthetic only: reserved example domains
      expect(c.from).toMatch(/\.example\.(com|org|net)>$/);
    }
    expect(new Set(cs.map((c) => c.id)).size).toBe(120);
  });
});

describe("BP-15 triage accuracy on E1 (F-S5-01)", () => {
  // @spec: prompts/BP-15-replies.md "Given the EVALS labelled set of ≥100 replies When triage runs Then accuracy is ≥90% and every opt-out type is caught (100% opt-out recall) (F-S5-01)."
  it("≥90% intent accuracy and 100% opt-out recall on recorded model answers (AI-55)", async () => {
    expect(existsSync(E1_CASSETTE_PATH), "record tests/fixtures/evals/replies.cassette.json (step 3)").toBe(true);
    const e1 = loadE1();
    const cassette = loadE1Cassette();
    let right = 0;
    const missedOptOuts: string[] = [];
    for (const c of e1.cases) {
      const rec = cassette.answers[c.id];
      expect(rec, c.id).toBeDefined();
      const model = fakeAnthropic({ small: (_r, n) => rec[n % 2] });
      const r = await triageReply({ text: c.body, auto: !c.human, aiOn: true }, { ai: model.deps });
      if (r.intent === c.intent) right++;
      if (OPT_OUT_TYPES.includes(c.intent) && !r.optOut) missedOptOuts.push(c.id);
    }
    expect(right / e1.cases.length).toBeGreaterThanOrEqual(0.9);
    expect(missedOptOuts).toEqual([]);
  });

  // @spec: prompts/BP-15-replies.md "the code opt-out keyword net and stop rule always run first"
  it("a hostile model that answers 'interested' to everything cannot hide an English opt-out phrase", async () => {
    const hostile = fakeAnthropic({ small: () => triageAnswer("interested") });
    for (const text of ["stop", "STOP", "Unsubscribe", "Remove me from your list.", "Take me off your list, thanks.", "Opt out", "Please stop emailing me."]) {
      const r = await triageReply({ text, auto: false, aiOn: true }, { ai: hostile.deps });
      expect(r.optOut, text).toBe(true);
      expect(r.intent, text).toBe("unsubscribe");
      expect(r.draftAllowed, text).toBe(false);
    }
  });
});

describe("BP-15 two independent quarantined runs (AGENTS §3 #9)", () => {
  // @spec: prompts/BP-15-replies.md "with AI on: two independent runs, DATA_MODEL reply_intent list, unsure or disagreement goes to Needs you without a draft"
  it("exactly two Small-tier calls, no tools in either, and agreement sets the intent", async () => {
    const model = happyModel("question_objection", { question_summary: "Asks about price" });
    const r = await triageReply({ text: "What does it cost?", auto: false, aiOn: true }, { ai: model.deps });
    const small = model.byTier("small");
    expect(small).toHaveLength(2);
    for (const q of small) expect(q.body.tools === undefined || (q.body.tools as unknown[]).length === 0).toBe(true);
    expect(r.intent).toBe("question_objection");
    expect(r.agreed).toBe(true);
    expect(r.intentBy).toBe("model");
    expect(r.draftAllowed).toBe(true);
  });

  // @spec: prompts/BP-15-replies.md "unsure or disagreement goes to Needs you without a draft"
  it("when the two runs disagree, or agree on unsure, the reply goes to Needs you with no draft", async () => {
    const split = fakeAnthropic({ small: (_r, n) => triageAnswer(n === 0 ? "interested" : "not_now") });
    const a = await triageReply({ text: "Maybe. Depends.", auto: false, aiOn: true }, { ai: split.deps });
    expect(a.agreed).toBe(false);
    expect(a.needsYou).toBe(true);
    expect(a.draftAllowed).toBe(false);
    const unsure = await triageReply({ text: "Hmm.", auto: false, aiOn: true }, { ai: happyModel("unsure").deps });
    expect(unsure.needsYou).toBe(true);
    expect(unsure.draftAllowed).toBe(false);
  });

  // @spec: docs/spec/AGENTS.md "If either run or the keyword net finds an opt-out signal, it is treated as an opt-out."
  it("if either run says opt-out, it is an opt-out (the model can only add a stricter label)", async () => {
    const oneRun = fakeAnthropic({ small: (_r, n) => triageAnswer(n === 0 ? "interested" : "unsubscribe") });
    const r = await triageReply({ text: "Bitte entfernen Sie mich aus Ihrem Verteiler.", auto: false, aiOn: true }, { ai: oneRun.deps });
    expect(r.optOut).toBe(true);
    expect(r.intent).toBe("unsubscribe");
  });

  // @spec: prompts/BP-15-replies.md "Given \"Sort replies with AI\" off Then no reply text is sent to the model"
  it("with AI off no request is made and the result is Needs you", async () => {
    const model = happyModel("interested");
    const r = await triageReply({ text: "This is timely, tell me more.", auto: false, aiOn: false }, { ai: model.deps });
    expect(model.requests).toHaveLength(0);
    expect(r.intentBy).not.toBe("model");
    expect(r.needsYou).toBe(true);
    expect(r.draftAllowed).toBe(false);
  });
});

describe("BP-15 quoted text is stripped before classification (EM-37)", () => {
  const quoted =
    "No thanks.\n\nOn Mon, Dec 7, 2026 at 9:10 AM Avery Founder <avery@example-labs.example.com> wrote:\n> Hi there,\n> Teams like yours cut onboarding time with a short checklist. Interested?\n> Reply STOP to opt out.";

  // @spec: prompts/BP-15-replies.md "Given a reply quoting the original email Then classification uses only the new text (EM-37)."
  it("stripQuoted keeps only the new text (Gmail, Outlook and forwarded shapes)", () => {
    expect(stripQuoted(quoted).trim()).toBe("No thanks.");
    const outlook = "What does onboarding cost per seat?\n\n-----Original Message-----\nFrom: Avery Founder <avery@example-labs.example.com>\nSent: Monday, December 7, 2026 9:10 AM\n\nInterested?";
    expect(stripQuoted(outlook).trim()).toBe("What does onboarding cost per seat?");
  });

  // @spec: prompts/BP-15-replies.md "Given a reply quoting the original email Then classification uses only the new text (EM-37)."
  it("the model is shown only the new text, and our quoted 'Reply STOP' never makes it an opt-out", async () => {
    const model = happyModel("not_interested");
    const r = await triageReply({ text: quoted, auto: false, aiOn: true }, { ai: model.deps });
    for (const q of model.byTier("small")) {
      expect(q.text).toContain("No thanks.");
      expect(q.text).not.toContain("Interested?");
      expect(q.text).not.toContain("Reply STOP");
    }
    expect(r.intent).toBe("not_interested");
    const yes = await triageReply({ text: quoted.replace("No thanks.", "Yes, tell me more."), auto: false, aiOn: true }, { ai: happyModel("interested").deps });
    expect(yes.optOut).toBe(false);
  });
});

describe("BP-15 not interested: handled, suppressed, no card, no closing note (D101)", () => {
  // @spec: prompts/BP-15-replies.md "Given a \"not interested\" reply Then it never appears as a card, the person is suppressed and no closing note is drafted (D101)."
  it("a not-interested reply is handled + suppressed, never a card, and no draft or drafter call exists", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    expect((await setAiSorting(db, ownerCtx(w.ws), { on: true, noticeSeen: true })).ok).toBe(true);
    const id = await insertReply(db, w, { text: "Not for us, thanks." });
    const model = happyModel("not_interested");
    const { deps, suppression } = replyDeps(model);
    const res = await handleReply(db, id, deps);
    expect(res.intent).toBe("not_interested");
    expect((await replyRow(db, id)).status).toBe("handled");
    expect(await suppression.isSuppressed(w.ws, { email: w.personEmail })).toBe(true);
    expect(res.draftId).toBeNull();
    expect(model.byTier("mid")).toHaveLength(0);
    expect(await count(db, "select count(*)::int as n from reply_drafts where reply_id = $1", [id])).toBe(0);
    expect((await replyCards(db)).map((c) => c.replyId)).not.toContain(id);
  });
});
