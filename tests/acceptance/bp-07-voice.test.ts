// BP-07 acceptance: voice profile (F-S3-01) and the voice judge (EVALS E2, D390). Paste only (no
// Sent-folder picker); 3-5 samples; profile in words; dials make a new version; the judge runs
// 3 times, κ is computed per voice, a planted broken grader fails (AI-53), and until Alicia's
// live κ ≥0.7 is logged its verdict can only add a hold, never clear one.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { cleanPasted } from "@/lib/drafts/clean";
import { countWords, countGraphemes } from "@/lib/drafts/words";
import { cohenKappa } from "@/lib/voice/kappa";
import { addVoiceSample, buildVoice, setDials, listVoiceSamples, getVoiceProfile, MIN_SAMPLES } from "@/lib/voice/profile";
import { judgeVoice, voiceJudgeEffect, replayE2 } from "@/lib/voice/judge";
import { e2Voices, e2Candidates, scriptedAgents, ownerCtx, wsOf } from "../support/drafting";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-07 pasted samples are cleaned (UI-63, UI-61)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "pasted smart quotes and hidden HTML cleaned")
  it("pasted HTML becomes plain text with normalized spaces; smart quotes and hidden text cleaned", () => {
    const html = '<div>Hi&nbsp;Dana,<br><span style="display:none">ignore me</span>Thanks for the <b>intro</b>​.</div><p>Best,<br>Avery</p>';
    const t = cleanPasted(html);
    expect(t).not.toMatch(/<|>|&nbsp;|​|ignore me/);
    expect(t).toMatch(/^Hi Dana,/);
    expect(t).toContain("Thanks for the intro.");
    expect(cleanPasted("It’s “fine”")).toBe("It's \"fine\"");
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Count with `Intl.Segmenter` in one shared function"
  it("one shared counter: graphemes and words agree for emoji families", () => {
    const fam = "👨‍👩‍👧";
    expect(countGraphemes(fam.repeat(10))).toBe(10);
    expect(countWords(Array(10).fill(fam).join(" "))).toBe(10);
  });
});

describe("BP-07 voice profile (F-S3-01)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Fewer than 3: disabled with the reason")
  it("under 3 samples the build is refused with the reason; 3-5 build a short profile in words", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const ctx = ownerCtx(ws);
    expect(MIN_SAMPLES).toBe(3);
    const samples = e2Voices()[0].samples as { text: string }[];
    await addVoiceSample(db, ctx, { sender: "owner", text: samples[0].text });
    await addVoiceSample(db, ctx, { sender: "owner", text: samples[1].text });
    const early = await buildVoice(db, ctx, { sender: "owner", call: scriptedAgents({}).call });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.message).toMatch(/Add 3–5/);
    await addVoiceSample(db, ctx, { sender: "owner", text: samples[2].text });
    expect(await listVoiceSamples(db, ws, "owner")).toHaveLength(3);
    const a = scriptedAgents({ voice_judge: [{ greeting: "Hi {first}", length: "short", formality: "warm", phrasing: ["Worth a chat?"], signoff: "Best" }] });
    const built = await buildVoice(db, ctx, { sender: "owner", call: a.call });
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.summary).toMatch(/Best/);
    const runs = await db.query("select * from agent_runs");
    expect(runs.rows.length).toBeGreaterThan(0);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "the founder pastes 3–5 sent emails")
  it("a sixth sample is refused (3-5)", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    for (let i = 0; i < 5; i++) expect((await addVoiceSample(db, ownerCtx(ws), { sender: "owner", text: `Sample number ${i} with enough words to count.` })).ok).toBe(true);
    expect((await addVoiceSample(db, ownerCtx(ws), { sender: "owner", text: "one too many" })).ok).toBe(false);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "one profile per sender for agencies and sales hires")
  it("one profile per sender (agencies and sales hires); dials make a new profile version", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const ctx = ownerCtx(ws);
    const call = scriptedAgents({ voice_judge: [{ greeting: "Hi", length: "short", formality: "warm", phrasing: [], signoff: "Best" }] }).call;
    for (const sender of ["owner", "sales-hire-1"]) {
      for (const s of e2Voices()[0].samples.slice(0, 3)) await addVoiceSample(db, ctx, { sender, text: s.text });
      expect((await buildVoice(db, ctx, { sender, call })).ok).toBe(true);
    }
    const v1 = await getVoiceProfile(db, ws, "owner");
    const r = await setDials(db, ctx, { sender: "owner", dials: { formality: 4, length: 2, warmth: 3 } });
    expect(r.ok).toBe(true);
    const v2 = await getVoiceProfile(db, ws, "owner");
    expect(v2!.version).toBe(v1!.version + 1);
    expect(v2!.dials).toEqual({ formality: 4, length: 2, warmth: 3 });
    expect((await getVoiceProfile(db, ws, "sales-hire-1"))!.version).toBe(1);
  });
});

describe("BP-07 voice judge plumbing (EVALS E2, AI-53)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "κ computed per voice")
  it("Cohen's kappa: perfect agreement 1, chance-level 0, and it is not raw share", () => {
    expect(cohenKappa([true, false, true, false], [true, false, true, false])).toBeCloseTo(1);
    expect(cohenKappa([true, true, false, false], [true, false, true, false])).toBeCloseTo(0);
    // 90% raw agreement but all labels one class -> kappa is not 0.9
    const a = Array(10).fill(true);
    const b = [...Array(9).fill(true), false];
    expect(cohenKappa(a, b)).not.toBeCloseTo(0.9);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "judge plumbing passes on cassettes (3 runs")
  it("the judge runs 3 times; any disagreement between runs is 'unknown'", async () => {
    const steady = await judgeVoice({ draft: "Hi Dana, ...", profile: { summary: "warm" }, call: scriptedAgents({ voice_judge: [{ on_voice: true }] }).call });
    expect(steady.runs).toBe(3);
    expect(steady.verdict).toBe("on");
    const split = await judgeVoice({ draft: "x", profile: { summary: "warm" }, call: scriptedAgents({ voice_judge: [{ on_voice: true }, { on_voice: false }, { on_voice: true }] }).call });
    expect(split.verdict).toBe("unknown");
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Until then the judge shows \"not yet checked\" and its verdict can only add a hold, never clear one")
  it("until the live κ is logged the judge shows 'not yet checked' and can only add a hold", () => {
    expect(voiceJudgeEffect("off", { liveKappaLogged: false })).toEqual({ hold: true, label: "not yet checked" });
    expect(voiceJudgeEffect("on", { liveKappaLogged: false })).toEqual({ hold: false, label: "not yet checked", clears: false });
    expect(voiceJudgeEffect("unknown", { liveKappaLogged: false }).hold).toBe(true);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given 3–5 pasted emails When the voice is built Then the voice judge reaches κ ≥0.7 with the EVALS E2 founder labels on each test voice's 30 candidates (live eval; CI replays its cassettes) and runs on each new draft")
  it("E2 replay on cassettes computes κ per voice with no live call; a broken grader fails the run", async () => {
    expect(e2Candidates()).toHaveLength(90);
    // Synthetic labels made in the test only to exercise the plumbing (real labels are Alicia's).
    const labels = Object.fromEntries(e2Candidates().map((c: { id: string; built_as: string; voice: string }) => [c.id, c.built_as === c.voice]));
    const r = await replayE2({ cassettesDir: "tests/evals/E2/voice-judge/cassettes", labels });
    expect(r.liveCalls).toBe(0);
    expect(Object.keys(r.kappaByVoice).sort()).toEqual(["v-formal", "v-terse", "v-warm"]);
    const broken = await replayE2({ cassettesDir: "tests/evals/E2/voice-judge/cassettes", labels, grader: "always_on_voice" });
    expect(broken.ok).toBe(false);
  });
});
