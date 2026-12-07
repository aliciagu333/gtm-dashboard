// AI-41 re-test for BP-07: the writer may not call stale or undated evidence "recent"; the
// writer input marks it stale and the reviewer rejects "recently".
import { describe, expect, it } from "vitest";
import { reviewDraft } from "@/lib/agents/reviewer";
import { writerCardView } from "@/lib/agents/writer";
import { goodDraft, e3Proof, scriptedAgents, reviewerVerdict, T0 } from "../support/drafting";

describe("AI-41 stale evidence is never 'recent'", () => {
  it("a card dated 400 days ago is marked stale in the writer's view", () => {
    const d = goodDraft();
    d.cards[0].published_at = "2025-11-05";
    const v = writerCardView(d.cards[0], { nowMs: T0, field: "funding_round" });
    expect(v.stale).toBe(true);
  });

  it("the reviewer holds a draft that calls a stale fact recent", async () => {
    const d = goodDraft();
    d.cards[0].published_at = "2025-11-05";
    d.sentences[0] = { text: "Congrats on the recent funding round.", claim_ids: [d.cards[0].id] };
    const r = await reviewDraft({ doc: d, proof: e3Proof(), call: scriptedAgents({ reviewer: [reviewerVerdict()] }).call, nowMs: T0 });
    expect(r.status).toBe("hold");
  });
});
