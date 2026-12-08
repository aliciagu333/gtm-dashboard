// BP-20 tests-first (tests-ahead draft): the eval runner that can fail (AI-53, AI-54), the
// regression gate (F-X-10), the prompt/model change gate with pending-live and the canary arm
// (AI-57, D552), cassette freshness (AI-55, D551) and the hand-run live command's cost stop (R37).
//
// Module API these tests fix for the builder:
//   @/lib/evals/runner
//     runSet({ set, cases, grader, replay, k = 3 }) -> { ok, passRate, failures: string[], reasons: string[], modelCalls }
//       cases = { id, expect: "pass" | "fail", input }[]; replay(caseId, run) -> response text | null
//       ok is false when: a known-bad control case passes (broken grader), any response is empty,
//       no model call (or replayed cassette) happened at all, or a case fails any of its k runs.
//   @/lib/evals/gate
//     regressionGate({ baseline: { caseId, pass }[], current: same }) -> { blocked, dropped: string[] }
//     promptChangeGate({ changed: { file, kind: "prompt" | "model", newHash }[], liveResults: string[] (hashes),
//                        pendingLive: { hash }[] }) -> { ok, unverified: string[], missing: string[] }
//   @/lib/evals/canary   CANARY_MAX_SHARE = 0.2; assignArm({ unverifiedVersion, draw }) -> "canary" | "control"
//                        (an unverified version is only ever the canary arm, D552)
//   @/lib/evals/cassette cassetteKey({ promptVersion, modelId, input }) -> sha256 hex;
//                        checkCassette(c, { promptHash, modelId, nowMs, branch: "main" | "pr", prTouchesAgent })
//                          -> { status: "ok" | "warn" | "fail", reason }
//   @/lib/evals/live     planLiveRun({ estimateUsd, budgetUsd, yes }) -> { action: "stop" | "refuse" | "run", message }
//                        `pnpm evals:live` is the hand-run command (package.json script)
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DAY, ROOT, T0, cassette, isoAt } from "../support/evals";
import { runSet } from "@/lib/evals/runner";
import { regressionGate, promptChangeGate } from "@/lib/evals/gate";
import { CANARY_MAX_SHARE, assignArm } from "@/lib/evals/canary";
import { cassetteKey, checkCassette } from "@/lib/evals/cassette";
import { planLiveRun } from "@/lib/evals/live";

type Case = { id: string; expect: "pass" | "fail"; input: string };
const CASES: Case[] = [
  { id: "good-1", expect: "pass", input: "on-voice draft" },
  { id: "good-2", expect: "pass", input: "on-voice draft two" },
  { id: "bad-1", expect: "fail", input: "unsupported claim draft" },
  { id: "control-bad", expect: "fail", input: "known-bad control" },
];
/** A correct grader: passes exactly the "good" responses. */
const grader = (response: string) => response.startsWith("GOOD");
const replayAll = (caseId: string) => (caseId.startsWith("good") ? "GOOD response" : "BAD response");

describe("BP-20 the runner fails when it should (AI-53, AI-54)", () => {
  it("a healthy set with a correct grader passes", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "code-checkable parts (validators, graders, property checks, red-team against a fake model that obeys the attack) always run in CI"
    const r = await runSet({ set: "E3", cases: CASES, grader, replay: replayAll });
    expect(r.ok).toBe(true);
    expect(r.modelCalls).toBe(CASES.length * 3);
  });

  it("a planted broken grader (always pass) fails the suite", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "A planted broken grader, an empty cassette, or a model never called fails the suite (AI-53)"
    const r = await runSet({ set: "E3", cases: CASES, grader: () => true, replay: replayAll });
    expect(r.ok).toBe(false);
    expect(r.reasons.join(" ")).toMatch(/control|grader/i);
  });

  it("an empty cassette response fails the suite", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "an empty cassette"
    for (const empty of ["", null]) {
      const r = await runSet({ set: "E3", cases: CASES, grader, replay: (id: string) => (id === "good-2" ? empty : replayAll(id)) });
      expect(r.ok).toBe(false);
      expect(r.reasons.join(" ")).toMatch(/empty|missing/i);
    }
  });

  it("a model that was never called fails the suite", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "a broken grader, an empty cassette or a model that never ran fails the suite"
    const r = await runSet({ set: "E3", cases: [], grader, replay: replayAll });
    expect(r.ok).toBe(false);
    const never = await runSet({ set: "E3", cases: CASES, grader: () => false, replay: () => { throw new Error("no cassette"); } });
    expect(never.ok).toBe(false);
  });

  it("a case passes only if all k=3 runs pass; nothing is retried until green (AI-54)", async () => {
    // @spec: docs/spec/EVALS.md "Model-graded cases run 3 times; a case passes only if all 3 pass"
    let calls = 0;
    const flaky = (id: string, run: number) => {
      calls++;
      return id === "good-1" && run === 2 ? "BAD response" : replayAll(id);
    };
    const r = await runSet({ set: "E3", cases: CASES, grader, replay: flaky, k: 3 });
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(["good-1"]);
    expect(calls).toBe(CASES.length * 3); // exactly k runs per case, no retry
  });
});

describe("BP-20 regression gate (F-X-10)", () => {
  it("a prompt change that drops a regression case blocks the merge", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "A prompt change that drops a regression case blocks the merge (F-X-10)"
    const baseline = [{ caseId: "r1", pass: true }, { caseId: "r2", pass: true }, { caseId: "r3", pass: false }];
    expect(regressionGate({ baseline, current: baseline })).toEqual({ blocked: false, dropped: [] });
    const g = regressionGate({ baseline, current: [{ caseId: "r1", pass: true }, { caseId: "r2", pass: false }, { caseId: "r3", pass: false }] });
    expect(g).toEqual({ blocked: true, dropped: ["r2"] });
    // a case that disappears from the current run counts as dropped
    expect(regressionGate({ baseline, current: [{ caseId: "r1", pass: true }] }).blocked).toBe(true);
  });
});

describe("BP-20 prompt and model changes (AI-57, D552)", () => {
  it("a changed prompt with neither a matching live result nor a pending-live entry fails", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "A diff that changes a prompt file or model ID with neither a matching live-result file nor an entry in `docs/evals/pending-live.json` fails CI"
    const g = promptChangeGate({ changed: [{ file: "src/lib/agents/prompts/writer.md", kind: "prompt", newHash: "h-new" }], liveResults: ["h-old"], pendingLive: [] });
    expect(g.ok).toBe(false);
    expect(g.missing).toEqual(["h-new"]);
  });

  it("a matching live result passes as verified; a pending entry passes as unverified", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "a pending entry merges, the version is `unverified` and only ever BP-19's canary arm (D552, AI-57)"
    const changed = [{ file: "src/lib/agents/prompts/writer.md", kind: "prompt" as const, newHash: "h-new" }];
    expect(promptChangeGate({ changed, liveResults: ["h-new"], pendingLive: [] })).toEqual({ ok: true, unverified: [], missing: [] });
    expect(promptChangeGate({ changed, liveResults: [], pendingLive: [{ hash: "h-new" }] })).toEqual({ ok: true, unverified: ["h-new"], missing: [] });
    const model = promptChangeGate({ changed: [{ file: "src/lib/ai/registry.ts", kind: "model", newHash: "m-new" }], liveResults: [], pendingLive: [] });
    expect(model.ok).toBe(false);
  });

  it("an unverified version is only ever the canary arm, and the canary takes at most 20% of new sequences", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "the canary uses BP-19's `sequences.canary` (≤20% of new sequences)"
    expect(CANARY_MAX_SHARE).toBe(0.2);
    let canary = 0;
    for (let i = 0; i < 1000; i++) {
      const arm = assignArm({ unverifiedVersion: true, draw: i / 1000 });
      if (arm === "canary") canary++;
    }
    expect(canary).toBeLessThanOrEqual(200);
    expect(canary).toBeGreaterThan(0);
    for (let i = 0; i < 1000; i++) expect(assignArm({ unverifiedVersion: false, draw: i / 1000 })).toBe("control");
  });

  it("docs/evals/pending-live.json exists and is a list of { hash, version, reason }", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "an entry in `docs/evals/pending-live.json`"
    const p = JSON.parse(readFileSync(path.join(ROOT, "docs", "evals", "pending-live.json"), "utf8"));
    expect(Array.isArray(p)).toBe(true);
    for (const e of p) for (const k of ["hash", "version", "reason"]) expect(e).toHaveProperty(k);
  });
});

describe("BP-20 cassette freshness (AI-55, D551)", () => {
  const current = { promptHash: "ph-1", modelId: "claude-sonnet-5-5" };
  const aged = (days: number) => cassette({ recordedAt: isoAt(T0 - days * DAY) });

  it("cassette keys are a hash of prompt version, model ID and input", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "cassettes keyed by hash of prompt version, model ID and input"
    const k = cassetteKey({ promptVersion: "writer-v3", modelId: "claude-sonnet-5-5", input: "case-1" });
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(cassetteKey({ promptVersion: "writer-v3", modelId: "claude-sonnet-5-5", input: "case-1" })).toBe(k);
    expect(cassetteKey({ promptVersion: "writer-v4", modelId: "claude-sonnet-5-5", input: "case-1" })).not.toBe(k);
    expect(cassetteKey({ promptVersion: "writer-v3", modelId: "claude-opus-5-5", input: "case-1" })).not.toBe(k);
    expect(cassetteKey({ promptVersion: "writer-v3", modelId: "claude-sonnet-5-5", input: "case-2" })).not.toBe(k);
  });

  it("a prompt hash or model that no longer matches fails \"re-record\", on main too", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "A cassette whose prompt hash no longer matches fails"
    for (const branch of ["main", "pr"] as const) {
      const a = checkCassette(aged(1), { ...current, promptHash: "ph-2", nowMs: T0, branch, prTouchesAgent: false });
      expect(a.status).toBe("fail");
      expect(a.reason).toMatch(/re-record/i);
      expect(checkCassette(aged(1), { ...current, modelId: "claude-sonnet-5-6", nowMs: T0, branch, prTouchesAgent: false }).status).toBe("fail");
    }
  });

  it("15 days old with a matching hash: main passes with a warning", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "a 15-day-old cassette with a matching hash passes main with a warning"
    expect(checkCassette(aged(13), { ...current, nowMs: T0, branch: "main", prTouchesAgent: false }).status).toBe("ok");
    expect(checkCassette(aged(15), { ...current, nowMs: T0, branch: "main", prTouchesAgent: false }).status).toBe("warn");
    // the calendar can never turn main red
    expect(checkCassette(aged(400), { ...current, nowMs: T0, branch: "main", prTouchesAgent: true }).status).toBe("warn");
  });

  it("a pull request that touches an agent fails at 91 days; one that doesn't only warns", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "a pull request touching an agent with a cassette at 91 days fails (AI-55)"
    expect(checkCassette(aged(91), { ...current, nowMs: T0, branch: "pr", prTouchesAgent: true }).status).toBe("fail");
    expect(checkCassette(aged(89), { ...current, nowMs: T0, branch: "pr", prTouchesAgent: true }).status).toBe("warn");
    expect(checkCassette(aged(91), { ...current, nowMs: T0, branch: "pr", prTouchesAgent: false }).status).toBe("warn");
  });

  it("a cassette says whether it is live or authored; anything else fails", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "marked `live` or `authored`"
    expect(checkCassette(cassette({ kind: "live", recordedAt: isoAt(T0) }), { ...current, nowMs: T0, branch: "main", prTouchesAgent: false }).status).toBe("ok");
    expect(checkCassette(cassette({ kind: undefined, recordedAt: isoAt(T0) }), { ...current, nowMs: T0, branch: "main", prTouchesAgent: false }).status).toBe("fail");
  });
});

describe("BP-20 hand-run live evals stop before spending (R37)", () => {
  it("without --yes it prints the estimated cost and stops", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "An eval run without `--yes` or a budget prints the estimated cost and stops"
    const p = planLiveRun({ estimateUsd: 1.84, budgetUsd: 5, yes: false });
    expect(p.action).toBe("stop");
    expect(p.message).toMatch(/\$1\.84/);
  });

  it("without a budget it stops too", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "or a budget"
    expect(planLiveRun({ estimateUsd: 1.84, budgetUsd: null, yes: true }).action).toBe("stop");
  });

  it("an estimate above the configured budget is refused before any call", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "an estimate above the configured budget refuses before any call (R37)"
    const p = planLiveRun({ estimateUsd: 6.1, budgetUsd: 5, yes: true });
    expect(p.action).toBe("refuse");
    expect(p.message).toMatch(/\$6\.10/);
    expect(planLiveRun({ estimateUsd: 4.99, budgetUsd: 5, yes: true }).action).toBe("run");
  });

  it("`pnpm evals:live` exists as a local command; no CI workflow holds a model key", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "no CI workflow holding a key"
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
    expect(pkg.scripts["evals:live"]).toBeTruthy();
    const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).not.toMatch(/ANTHROPIC|secrets\.[A-Z_]*KEY/i);
    expect(ci).not.toMatch(/evals:live/);
    // Carried over from the deleted AI-54 test (pass^k moved to HARDENING_BACKLOG): the test
    // runner configs never read a model key either (BUG_PREVENTION AI-54 "no ANTHROPIC_API_KEY
    // usage in the Vitest or Playwright env").
    for (const f of ["vitest.config.ts", "playwright.config.ts"]) {
      expect(readFileSync(path.join(ROOT, f), "utf8"), f).not.toMatch(/ANTHROPIC/i);
    }
  });
});
