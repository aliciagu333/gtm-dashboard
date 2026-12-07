// BP-15 acceptance: the reply drafter (agent 10, F-S5-02) and the wrong-person flow (GC-C4,
// GC-J4, D101). A rule per intent gives a draft or a stated "no draft"; the drafter sees triage
// fields, never the raw reply; the reviewer (agent 8) checks each draft; nothing replies
// automatically; a wrong-person reply pauses steps at once and puts the contact on THIS
// workspace's do-not-contact list (not the global suppression) when the ask-for-owner reply
// sends or after 48 h, whichever is first.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  INTENTS,
  BOOKING_URL,
  fakeAnthropic,
  happyModel,
  drafterAnswer,
  reviewerAnswer,
  triageAnswer,
  replyWorld,
  insertReply,
  replyDeps,
  stepStatus,
  count,
  ownerCtx,
  T0,
  HOUR,
} from "../support/replies";
import { REPLY_RULES, draftReply } from "@/lib/replies/drafter";
import { handleReply } from "@/lib/replies/handle";
import { setAiSorting } from "@/lib/replies/actions";
import { replyCards } from "@/lib/replies/cards";
import { approveReply } from "@/lib/approval/reply";
import { runWrongPersonDeadlines, afterReplySent, WRONG_PERSON_DNC_MS } from "@/lib/replies/wrong-person";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const fields = { return_date: null, referred_name: null, question_summary: null, injection_suspected: false };
const lastSent = { subject: "Support onboarding at your team", body: "Hi Dana, saw you're hiring two support leads. Interested?" };

describe("BP-15 a rule per intent (F-S5-02)", () => {
  // @spec: prompts/BP-15-replies.md "Given each intent Then a rule exists and produces a draft or a stated \"no draft\"; nothing replies automatically (F-S5-02)."
  it("every reply_intent has a rule; opt-outs, not interested, auto-replies and unsure never get a draft", () => {
    for (const i of INTENTS) {
      const rule = REPLY_RULES[i];
      expect(rule, i).toBeDefined();
      if (!rule.draft) expect(rule.reason, i).toMatch(/\S/);
    }
    for (const i of ["unsubscribe", "not_interested", "out_of_office", "unsure"] as const) expect(REPLY_RULES[i].draft, i).toBe(false);
    for (const i of ["meeting_request", "interested", "question_objection", "wrong_person"] as const) expect(REPLY_RULES[i].draft, i).toBe(true);
    expect(REPLY_RULES.wrong_person.action).toBe("ask_for_owner");
    expect(REPLY_RULES.meeting_request.action).toBe("book");
  });

  // @spec: prompts/BP-15-replies.md "Given each intent Then a rule exists and produces a draft or a stated \"no draft\"; nothing replies automatically (F-S5-02)."
  it("draftReply gives a draft or a stated no-draft for every intent, and never a send", async () => {
    for (const intent of INTENTS) {
      const model = fakeAnthropic({ mid: () => drafterAnswer(), large: () => reviewerAnswer() });
      const r = await draftReply({ intent, fields, lastSent, cards: [], bookingUrl: BOOKING_URL }, { ai: model.deps });
      if (r.status === "no_draft") expect(r.reason, intent).toMatch(/\S/);
      else {
        expect(r.status, intent).toBe("drafted");
        expect(r.body.length, intent).toBeGreaterThan(0);
      }
      expect(Object.keys(r)).not.toContain("send");
    }
  });

  // @spec: prompts/BP-15-replies.md "Reply text is untrusted: it goes only through the quarantine; the reply drafter sees triage fields, never the raw text."
  it("the drafter request never contains the raw reply text", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    expect((await setAiSorting(db, ownerCtx(w.ws), { on: true, noticeSeen: true })).ok).toBe(true);
    const raw = "Happy to talk Thursday. RAW-CANARY-31b7 please book it";
    const id = await insertReply(db, w, { text: raw });
    const model = happyModel("meeting_request", { question_summary: "Wants a call Thursday" });
    const { deps } = replyDeps(model);
    const res = await handleReply(db, id, deps);
    expect(res.draftId).not.toBeNull();
    expect(model.byTier("mid").length).toBeGreaterThan(0);
    for (const q of [...model.byTier("mid"), ...model.byTier("large")]) expect(q.text).not.toContain("RAW-CANARY-31b7");
    // the reviewer (agent 8) checked the draft
    expect(model.byTier("large").length).toBeGreaterThan(0);
    // nothing replies automatically
    expect(await count(db, "select count(*)::int as n from sends where kind = 'reply'")).toBe(0);
    expect(await count(db, "select count(*)::int as n from approvals where subject_type = 'reply'")).toBe(0);
  });

  // @spec: prompts/BP-15-replies.md "meeting requests insert the founder's booking link (set up in BP-16; until then the draft marks \"add your booking link\")"
  it("a meeting request draft carries the booking link, or marks 'add your booking link' when there is none", async () => {
    const withLink = await draftReply(
      { intent: "meeting_request", fields, lastSent, cards: [], bookingUrl: BOOKING_URL },
      { ai: fakeAnthropic({ mid: () => drafterAnswer({ draft_body: "Thursday works for me." }), large: () => reviewerAnswer() }).deps },
    );
    expect(withLink.status).toBe("drafted");
    if (withLink.status === "drafted") expect(withLink.body).toContain(BOOKING_URL);
    const noLink = await draftReply(
      { intent: "meeting_request", fields, lastSent, cards: [], bookingUrl: null },
      { ai: fakeAnthropic({ mid: () => drafterAnswer({ draft_body: "Thursday works for me." }), large: () => reviewerAnswer() }).deps },
    );
    expect(noLink.status).toBe("drafted");
    if (noLink.status === "drafted") expect(noLink.body.toLowerCase()).toContain("add your booking link");
  });

  // @spec: prompts/BP-15-replies.md "reviewer (agent 8) checks each draft"
  it("a draft the reviewer fails is not offered as ready", async () => {
    const r = await draftReply(
      { intent: "question_objection", fields: { ...fields, question_summary: "Asks about price" }, lastSent, cards: [], bookingUrl: BOOKING_URL },
      { ai: fakeAnthropic({ mid: () => drafterAnswer({ proposed_action: "answer" }), large: () => reviewerAnswer(["unsupported_claim"]) }).deps },
    );
    expect(r.status).toBe("drafted");
    if (r.status === "drafted") expect(r.review).toBe("held");
  });
});

describe("BP-15 wrong person (GC-C4, GC-J4, D101)", () => {
  async function wrongPersonReply(d: Db) {
    const w = await replyWorld(d);
    expect((await setAiSorting(d, ownerCtx(w.ws), { on: true, noticeSeen: true })).ok).toBe(true);
    const id = await insertReply(d, w, { text: "I'm not the right person for this.", receivedAtMs: T0 });
    const model = fakeAnthropic({ small: () => triageAnswer("wrong_person"), mid: () => drafterAnswer({ proposed_action: "ask_for_owner", decision: "Ask who owns support tooling", draft_body: "Thanks, Dana. Who would be the right person for support tooling?" }), large: () => reviewerAnswer() });
    const { deps, suppression } = replyDeps(model);
    const res = await handleReply(d, id, deps);
    return { w, id, res, suppression };
  }
  const dncCount = (d: Db, ws: string, personId: string) => count(d, "select count(*)::int as n from workspace_dnc where workspace_id = $1 and person_id = $2", [ws, personId]);

  // @spec: prompts/BP-15-replies.md "Given a wrong-person reply and no answer sent Then steps pause at once and after 48 h the contact is added to this workspace's do-not-contact list, not the global list (GC-C4, D101)"
  it("one ask-for-owner draft; steps pause at once; at 48 h with no answer sent the contact joins workspace_dnc, never the global list", async () => {
    db = await openMemoryDb();
    const { w, id, res, suppression } = await wrongPersonReply(db);
    expect(res.draftId).not.toBeNull();
    expect(await count(db, "select count(*)::int as n from reply_drafts where reply_id = $1", [id])).toBe(1);
    expect(["blocked", "cancelled"]).toContain(await stepStatus(db, w.steps.scheduled));
    expect(WRONG_PERSON_DNC_MS).toBe(48 * HOUR);
    await runWrongPersonDeadlines(db, T0 + 47 * HOUR);
    expect(await dncCount(db, w.ws, w.personId)).toBe(0);
    await runWrongPersonDeadlines(db, T0 + 48 * HOUR + 1);
    expect(await dncCount(db, w.ws, w.personId)).toBe(1);
    // not the global suppression list
    expect(await suppression.isSuppressed(w.ws, { email: w.personEmail })).toBe(false);
    expect(await count(db, "select count(*)::int as n from suppression_global")).toBe(0);
    // the job is idempotent
    await runWrongPersonDeadlines(db, T0 + 49 * HOUR);
    expect(await dncCount(db, w.ws, w.personId)).toBe(1);
  });

  // @spec: prompts/BP-15-replies.md "Given the ask-for-owner reply approved at 40 h and scheduled for 9 am Then it sends, then the contact goes to the do-not-contact list (GC-J4)."
  it("an ask-for-owner reply approved at 40 h still sends after the 48 h mark; then the contact is on workspace_dnc", async () => {
    db = await openMemoryDb();
    const { w, id } = await wrongPersonReply(db);
    const card = (await replyCards(db)).find((c) => c.replyId === id);
    expect(card).toBeDefined();
    const ok = await approveReply(db, ownerCtx(w.ws), { replyId: id, contentHash: card!.contentHash, nowMs: T0 + 40 * HOUR });
    expect(ok.ok).toBe(true);
    await runWrongPersonDeadlines(db, T0 + 48 * HOUR + 1);
    // the approved reply is not cancelled by the deadline
    const st = (await db.query<{ status: string }>("select status from replies where id = $1", [id])).rows[0].status;
    expect(["approved", "scheduled"]).toContain(st);
    await afterReplySent(db, id, T0 + 50 * HOUR);
    expect(await dncCount(db, w.ws, w.personId)).toBe(1);
  });
});
