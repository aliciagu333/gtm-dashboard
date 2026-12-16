// AI-65 re-test for BP-07: a reviewer fake that always rejects; the writer is called at most 3
// times and the draft is marked needs_you ("Needs you: couldn't draft").
import { describe, expect, it } from "vitest";
import { draftAndReview } from "@/lib/agents/reviewer";
import { scriptedAgents, reviewerVerdict, writerOutput, goodDraft, e3Proof, LEGAL, SENDER, T0 } from "../support/drafting";

describe("AI-65 writer/reviewer loop is bounded", () => {
  it("always-reject: ≤3 writer calls, then needs_you", async () => {
    const d = goodDraft();
    const a = scriptedAgents({
      writer: [writerOutput(), writerOutput({ mutate: (s, i) => i === 0 && (s.signoff = "Thanks,\nAvery") }), writerOutput({ mutate: (s, i) => i === 0 && (s.signoff = "Cheers,\nAvery") })],
      reviewer: [reviewerVerdict(["creepy_personalization"])],
    });
    const r = await draftAndReview({
      input: {
        accountId: d.account,
        stage: "seed",
        stageVersion: 1,
        contacts: [{ id: "p1", name: "Dana Reyes", title: "Head of Support", roleReason: "owns onboarding" }],
        cards: d.cards,
        whyRows: { whyThem: [d.cards[1].id], whyNow: [d.cards[0].id] },
        proof: e3Proof(),
        voice: { summary: "warm", dials: { formality: 2, length: 2, warmth: 4 } },
        legal: LEGAL,
        sender: SENDER,
      },
      call: a.call,
      nowMs: T0,
      currentStageVersion: async () => 1,
    });
    expect(a.calls.filter((c) => c.agent === "writer").length).toBeLessThanOrEqual(3);
    expect(r.status).toBe("needs_you");
  });
});
