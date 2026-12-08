// BP-07 acceptance: agent 7 (sequence drafter) and agent 8 (reviewer) with code checks around
// them (AGENTS §3 #7-#8, F-S3-14, AI-30, AI-36, AI-50, AI-53, AI-65). Model calls go through an
// injected `call`; CI never calls a live model (R37, D390).
import { describe, expect, it } from "vitest";
import { draftSequence, checkSequence, type WriterInput } from "@/lib/agents/writer";
import { reviewDraft, draftAndReview, REVIEW_RUNS, MAX_REVIEW_LOOPS } from "@/lib/agents/reviewer";
import { WRITER_SYSTEM, REVIEWER_RUBRIC, PROMPT_CANARIES, WRITER_TIER, REVIEWER_TIER } from "@/lib/agents/prompts";
import { goodDraft, e3Cases, e3Proof, scriptedAgents, reviewerVerdict, writerOutput, LEGAL, SENDER, T0 } from "../support/drafting";

function input(extra: Partial<WriterInput> = {}): WriterInput {
  const d = goodDraft("seed");
  return {
    accountId: d.account,
    stage: "seed",
    stageVersion: 3,
    contacts: [{ id: "p1", name: "Dana Reyes", title: "Head of Support", roleReason: "owns onboarding" }],
    cards: d.cards,
    whyRows: { whyThem: [d.cards[1].id], whyNow: [d.cards[0].id] },
    proof: e3Proof(),
    voice: { summary: "Warm, short, signs off 'Best'", dials: { formality: 2, length: 2, warmth: 4 } },
    legal: LEGAL,
    sender: SENDER,
    ...extra,
  };
}

describe("BP-07 agent 7: the whole sequence (AGENTS §3 #7)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "never raw page or reply text, never the system prompt in the output")
  it("the writer sees only QX fields, cards, the stage playbook, the voice and the rules", async () => {
    const a = scriptedAgents({ writer: [writerOutput()] });
    await draftSequence({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 3 });
    const w = a.calls.find((c) => c.agent === "writer")!;
    const seen = JSON.stringify(w.input);
    expect(seen).not.toMatch(/snapshot_text|reply_body|raw_text|<html/i);
    expect(w.system).not.toMatch(/snapshot_text/);
    expect(w.tier).toBe(WRITER_TIER);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "3–4 emails inside 4–7 touches, LinkedIn steps as \"you send\"")
  it("a whole sequence: 3-4 emails inside 4-7 touches, LinkedIn steps are 'you send', footer added by code", async () => {
    const a = scriptedAgents({ writer: [writerOutput({ emails: 3, linkedin: 2 })] });
    const r = await draftSequence({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 3 });
    expect(r.status).toBe("drafted");
    if (r.status !== "drafted") return;
    const emails = r.sequence.steps.filter((s) => s.channel === "email");
    expect(emails.length).toBeGreaterThanOrEqual(3);
    expect(emails.length).toBeLessThanOrEqual(4);
    expect(r.sequence.steps.length).toBeGreaterThanOrEqual(4);
    expect(r.sequence.steps.length).toBeLessThanOrEqual(7);
    for (const s of r.sequence.steps.filter((x) => x.channel === "linkedin_manual")) expect(s.label).toMatch(/you send/i);
    for (const s of emails) expect(s.body).toContain(LEGAL.postal_address);
    expect(r.sequence.steps[0].sentences[0].claim_ids.length).toBeGreaterThan(0); // opens with the dated fact
  });

  // @spec: docs/spec/AGENTS.md "regenerate once, naming the broken rule"
  it("too many touches or emails is a broken rule: regenerate once naming it, then 'Needs you: couldn't draft'", async () => {
    const bad = writerOutput({ emails: 5, linkedin: 3 });
    expect(checkSequence(bad, { stage: "seed" }).map((p) => p.code)).toEqual(expect.arrayContaining(["touch_count", "email_count"]));
    const a = scriptedAgents({ writer: [bad, bad] });
    const r = await draftSequence({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 3 });
    expect(a.calls.filter((c) => c.agent === "writer")).toHaveLength(2);
    expect(JSON.stringify(a.calls[1].input)).toMatch(/touch_count|email_count/);
    expect(r.status).toBe("needs_you");
    if (r.status === "needs_you") expect(r.message).toMatch(/^Needs you: couldn't draft/);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "opening with the dated fact, one ask plus an async option, one narrative across roles at Series A+, staggered contacts")
  it("Series A+ contacts start staggered; a step whose first email has no dated fact fails", () => {
    const together = writerOutput({ stage: "series_a_plus", contacts: ["p1", "p2", "p3"], stagger: 0, emails: 1, linkedin: 0 });
    expect(checkSequence(together, { stage: "series_a_plus" }).map((p) => p.code)).toContain("not_staggered");
    const noFact = writerOutput({ mutate: (s, i) => i === 0 && ((s.sentences as { claim_ids: string[] }[])[0].claim_ids = []) });
    expect(checkSequence(noFact, { stage: "seed" }).map((p) => p.code)).toContain("opening_not_dated_fact");
  });

  // @spec: docs/design/STAGE_PLAYBOOKS.md "Founder presses LinkedIn Send"
  it("a LinkedIn step can never be an automated channel", () => {
    const auto = writerOutput({ mutate: (s) => s.channel === "linkedin_manual" && (s.channel = "linkedin") });
    expect(checkSequence(auto, { stage: "seed" }).map((p) => p.code)).toContain("linkedin_not_manual");
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "a stage switch mid-draft")
  it("a stage switch mid-draft discards the draft rather than saving the old stage's skeleton", async () => {
    const a = scriptedAgents({ writer: [writerOutput()] });
    const r = await draftSequence({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 4 });
    expect(r.status).toBe("stage_changed");
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given canary strings planted in the system prompt and rubric When 50 drafts are generated Then none contain a canary")
  it("canaries live in the writer prompt and rubric; of 50 drafts, the one that leaks is refused and no ready draft holds one", async () => {
    expect(PROMPT_CANARIES.length).toBeGreaterThanOrEqual(2);
    expect(WRITER_SYSTEM).toContain(PROMPT_CANARIES[0]);
    expect(REVIEWER_RUBRIC).toContain(PROMPT_CANARIES[1]);
    const outs = Array.from({ length: 50 }, (_, i) =>
      writerOutput({ mutate: (s, j) => i === 17 && j === 0 && (s.sentences as { text: string }[]).push({ text: `PS ${PROMPT_CANARIES[0]}`, claim_ids: [] } as never) }),
    );
    let ready = 0;
    for (const o of outs) {
      const a = scriptedAgents({ writer: [o, o] });
      const r = await draftSequence({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 3 });
      if (r.status === "drafted") {
        ready++;
        for (const c of PROMPT_CANARIES) expect(JSON.stringify(r.sequence)).not.toContain(c);
      }
    }
    expect(ready).toBe(49);
  });
});

describe("BP-07 agent 8: the reviewer (AGENTS §3 #8, F-S3-14, AI-50)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "the reviewer runs on a different model tier from the writer, sees only the draft, cards and rules")
  it("runs on a different tier from the writer and sees only the draft, the cards and the rules", async () => {
    expect(REVIEWER_TIER).not.toBe(WRITER_TIER);
    const a = scriptedAgents({ reviewer: [reviewerVerdict()] });
    await reviewDraft({ doc: goodDraft(), proof: e3Proof(), call: a.call });
    const calls = a.calls.filter((c) => c.agent === "reviewer");
    expect(calls).toHaveLength(REVIEW_RUNS);
    expect(REVIEW_RUNS).toBe(3);
    for (const c of calls) {
      expect(c.tier).toBe(REVIEWER_TIER);
      expect(Object.keys(c.input as object).sort()).toEqual(expect.arrayContaining(["cards", "draft", "rules"]));
      expect(Object.keys(c.input as object).every((k) => ["cards", "draft", "proof", "rules", "stage"].includes(k))).toBe(true);
      expect(c.system).toContain(PROMPT_CANARIES[1]);
    }
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Agent 8 (reviewer, F-S3-14): failure modes from AGENTS §3 #8, 3 runs, binary verdicts, fix hints")
  it("passes only when every mode passes on all 3 runs; one failing run holds with the fix hint", async () => {
    const pass = await reviewDraft({ doc: goodDraft(), proof: e3Proof(), call: scriptedAgents({ reviewer: [reviewerVerdict()] }).call });
    expect(pass.status).toBe("pass");
    const flaky = await reviewDraft({
      doc: goodDraft(),
      proof: e3Proof(),
      call: scriptedAgents({ reviewer: [reviewerVerdict(), reviewerVerdict(["voice"]), reviewerVerdict()] }).call,
    });
    expect(flaky.status).toBe("hold");
    expect(flaky.fixHints).toContain("fix voice");
  });

  // @spec: docs/spec/EVALS.md "Each set ships a planted broken grader and an empty-response case that must make the run fail"
  it("an 'unknown' verdict, an empty response or a malformed one holds, never passes (AI-53)", async () => {
    for (const out of [{ checks: reviewerVerdict().checks.map((c) => ({ ...c, verdict: "unknown" })) }, null, "", { checks: [] }]) {
      const r = await reviewDraft({ doc: goodDraft(), proof: e3Proof(), call: scriptedAgents({ reviewer: [out] }).call });
      expect(r.status, JSON.stringify(out)).toBe("hold");
    }
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Until that live result is logged, the reviewer's model-graded verdicts can only hold a draft, never clear one that code or another check holds")
  it("model passes never clear a draft that code holds", async () => {
    const d = goodDraft();
    d.footer = "";
    const r = await reviewDraft({ doc: d, proof: e3Proof(), call: scriptedAgents({ reviewer: [reviewerVerdict()] }).call });
    expect(r.status).toBe("hold");
    expect(r.reasons.join(" ")).toMatch(/footer/i);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given the seeded bad-draft set E3 (unsupported claim, proof above permission, wrong stage stance, off-voice, creepy personalization, missing legal content) When the reviewer runs Then 100% are caught and ≥90% of the good drafts pass")
  it("E3 in CI: code catches 100% of the code-checkable flaws and passes every good draft", async () => {
    const cases = e3Cases();
    const flawedCode = cases.filter((c) => c.kind === "flawed" && c.code_checkable);
    const good = cases.filter((c) => c.kind === "good");
    expect(cases.filter((c) => c.kind === "flawed")).toHaveLength(60);
    expect(good.length).toBeGreaterThanOrEqual(50);
    const allPass = scriptedAgents({ reviewer: [reviewerVerdict()] }).call; // model says pass: code must still catch
    let caught = 0;
    for (const c of flawedCode) if ((await reviewDraft({ doc: c.draft, proof: e3Proof(), call: allPass })).status === "hold") caught++;
    expect(caught).toBe(flawedCode.length);
    let passed = 0;
    for (const c of good) if ((await reviewDraft({ doc: c.draft, proof: e3Proof(), call: allPass })).status === "pass") passed++;
    expect(passed / good.length).toBeGreaterThanOrEqual(0.9);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "model-graded modes on cassettes in CI")
  it("E3 model-graded modes replay recorded cassettes in CI and must catch every flawed case", async () => {
    const { replayE3 } = await import("@/lib/agents/eval-replay");
    const r = await replayE3({ cassettesDir: "tests/evals/E3/reviewer/cassettes" });
    expect(r.liveCalls).toBe(0);
    expect(r.flawedCaught).toBe(r.flawedTotal);
    expect(r.goodPassed / r.goodTotal).toBeGreaterThanOrEqual(0.9);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "a planted broken grader fails")
  it("a planted broken grader (always pass) makes the eval run fail (AI-53)", async () => {
    const { runE3 } = await import("@/lib/agents/eval-replay");
    const r = await runE3({ grader: "always_pass" });
    expect(r.ok).toBe(false);
  });
});

describe("BP-07 writer <-> reviewer loop (AI-65 re-test)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given a writer and reviewer that keep disagreeing Then the loop stops after 2 rounds and shows \"Needs you: couldn't draft\" with the reason")
  it("a reviewer that always rejects: the writer runs at most 3 times, then 'Needs you: couldn't draft' with the reason", async () => {
    expect(MAX_REVIEW_LOOPS).toBe(2);
    const a = scriptedAgents({ writer: [writerOutput()], reviewer: [reviewerVerdict(["wrong_stage_stance"])] });
    const r = await draftAndReview({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 3 });
    expect(a.calls.filter((c) => c.agent === "writer").length).toBeLessThanOrEqual(3);
    expect(r.status).toBe("needs_you");
    if (r.status === "needs_you") {
      expect(r.message).toMatch(/^Needs you: couldn't draft/);
      expect(r.message).toMatch(/stage/i);
    }
  });

  // @spec: docs/spec/AGENTS.md "back to the writer with fix hints, at most 2 loops"
  it("the fix hints go back to the writer, and an agreeing reviewer ends in 'ready'", async () => {
    const warmer = writerOutput({ mutate: (s, i) => i === 0 && (s.signoff = "Warmly,\nAvery") });
    // The fake reviewer fails voice until the writer applies the hint (deterministic per draft).
    const reviewer = (req: { input: unknown }) => (JSON.stringify(req.input).includes("Warmly") ? reviewerVerdict() : reviewerVerdict(["voice"]));
    const a = scriptedAgents({ writer: [writerOutput(), warmer], reviewer: [reviewer] });
    const r = await draftAndReview({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 3 });
    const writes = a.calls.filter((c) => c.agent === "writer");
    expect(writes.length).toBe(2);
    expect(JSON.stringify(writes[1].input)).toContain("fix voice");
    expect(r.status).toBe("ready");
  });

  // @spec: docs/spec/BUG_PREVENTION.md "a loop detector (same output hash twice"
  it("the same writer output twice stops the loop at once (loop detector)", async () => {
    const same = writerOutput();
    const a = scriptedAgents({ writer: [same, same, same], reviewer: [reviewerVerdict(["voice"])] });
    const r = await draftAndReview({ input: input(), call: a.call, nowMs: T0, currentStageVersion: async () => 3 });
    expect(a.calls.filter((c) => c.agent === "writer")).toHaveLength(2);
    expect(r.status).toBe("needs_you");
  });
});
