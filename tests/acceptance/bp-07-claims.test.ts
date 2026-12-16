// BP-07 acceptance: claim-level sources and evidence-level behaviour (F-S3-03, F-S3-04, F-S9-03,
// GC-F4, WEB-22, AI-38, AI-41). Every factual sentence carries claim chips; an unsourced fact is
// "Unverified" and blocks approval until edited or acknowledged; a card whose excerpt was not
// found on the page can never be queued (BP-03b's excerpt_found predicate, D159).
import { describe, expect, it } from "vitest";
import { sentenceChips, unverifiedSentences, canQueue, evidencePlan } from "@/lib/drafts/claims";
import { goodDraft, T0 } from "../support/drafting";

describe("BP-07 claim chips and Unverified facts (F-S3-03)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given a draft sentence with a fact not linked to a card Then it shows \"Unverified\" and the draft cannot be approved until edited or acknowledged")
  it("a fact about the prospect with no card is Unverified and blocks; acknowledging it clears the block", () => {
    const d = goodDraft();
    d.sentences.splice(1, 0, { text: `${d.cards[0].claim_text.split(" raised")[0]} lost two large customers in March.`, claim_ids: [] });
    const u = unverifiedSentences(d);
    expect(u).toEqual([1]);
    expect(canQueue(d, { acknowledged: [] }).ok).toBe(false);
    expect(canQueue(d, { acknowledged: [] }).reasons).toContain("unverified_fact");
    expect(canQueue(d, { acknowledged: [1] }).ok).toBe(true);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "every factual sentence maps to a claim_id")
  it("sentences with numbers or the prospect's name need a claim; general sentences and the ask do not", () => {
    const d = goodDraft("pre_seed");
    expect(unverifiedSentences(d)).toEqual([]);
    d.sentences.splice(2, 0, { text: "Their churn rose 12% this year.", claim_ids: [] });
    expect(unverifiedSentences(d)).toEqual([2]);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "every factual sentence maps to a claim_id checked by code")
  it("a claim id that is not one of the account's cards does not count as a source (AI-38)", () => {
    const d = goodDraft();
    d.sentences[0].claim_ids = ["someone-elses-card"];
    expect(unverifiedSentences(d)).toContain(0);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "a chip on a non-English source reads \"translated\"")
  it("a chip on a non-English source reads 'translated' (WEB-22)", () => {
    const d = goodDraft();
    d.cards[1].lang = "de";
    const chips = sentenceChips(d, { nowMs: T0 });
    expect(chips[0].map((c) => c.label)).toContain("translated");
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "no stale, Wrong-flagged or injection_suspected cards")
  it("a card flagged Wrong never counts as a source", () => {
    const d = goodDraft();
    d.cards[1].flagged_wrong = true;
    expect(unverifiedSentences(d)).toContain(0);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given a draft citing an excerpt that is not on the source page Then it cannot be queued")
  it("a cited card whose excerpt was not found on the page cannot be queued, even if acknowledged (GC-F4)", () => {
    const d = goodDraft();
    d.cards[1].excerpt_found = false;
    const r = canQueue(d, { acknowledged: [0] });
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain("excerpt_not_found");
  });

  // @spec: docs/spec/BUG_PREVENTION.md
  // (traces to: docs/spec/BUG_PREVENTION.md "The writer may not use \"recent\" for stale or unknown dates")
  it("'recent' wording on a stale or undated card is refused (AI-41 re-test)", () => {
    const d = goodDraft();
    d.cards[1].published_at = "2025-11-01"; // 400 days before T0
    const company = d.cards[1].claim_text.split(" is hiring")[0];
    d.sentences[0].text = `Saw that ${company} recently started hiring support engineers.`;
    const chips = sentenceChips(d, { nowMs: T0 });
    expect(chips[0].map((c) => c.label)).toContain("stale");
    expect(canQueue(d, { acknowledged: [], nowMs: T0 }).reasons).toContain("stale_recent_wording");
  });
});

describe("BP-07 evidence level decides what gets drafted (F-S3-04, F-S9-03)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given \"Some\" evidence Then a shorter \"Low evidence\" draft with 2 options appears; Given \"None\" Then no draft until \"Draft anyway\"")
  it("Strong drafts normally; Some drafts a shorter 'Low evidence' version with 2 options; None drafts nothing", () => {
    expect(evidencePlan("strong", { draftAnyway: false })).toEqual({ draft: true, label: null, options: 1 });
    expect(evidencePlan("some", { draftAnyway: false })).toEqual({ draft: true, label: "Low evidence", options: 2, shorter: true });
    expect(evidencePlan("none", { draftAnyway: false })).toEqual({ draft: false, label: null, options: 0, reason: expect.stringMatching(/Draft anyway/) });
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "which still cannot enter review without sourced Why rows")
  it("'Draft anyway' on None makes a Low evidence draft that still cannot enter review without sourced Why rows", () => {
    const p = evidencePlan("none", { draftAnyway: true });
    expect(p.draft).toBe(true);
    expect(p.label).toBe("Low evidence");
    expect(p.reviewBlockedWithoutSourcedWhy).toBe(true);
  });
});
