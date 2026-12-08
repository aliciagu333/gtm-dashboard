// EM-61 (BP-07): follow-ups are locked to "Re: " + the first subject so threads hold; the writer
// cannot change them (the stored subject is set by code).
import { describe, expect, it } from "vitest";
import { draftSequence } from "@/lib/agents/writer";
import { scriptedAgents, writerOutput, goodDraft, e3Proof, LEGAL, SENDER, T0 } from "../support/drafting";

describe("EM-61 follow-up subjects stay 'Re: ' + step 1", () => {
  it("whatever subject the writer proposes for step 2, the stored one is 'Re: ' + step 1's", async () => {
    const d = goodDraft();
    const out = writerOutput({ mutate: (s, i) => i === 1 && (s.subject = "A brand new subject") });
    const r = await draftSequence({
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
      call: scriptedAgents({ writer: [out] }).call,
      nowMs: T0,
      currentStageVersion: async () => 1,
    });
    expect(r.status).toBe("drafted");
    if (r.status !== "drafted") return;
    const emails = r.sequence.steps.filter((s) => s.channel === "email" && s.contactId === "p1");
    for (const s of emails.slice(1)) expect(s.subject).toBe(`Re: ${emails[0].subject}`);
  });
});
