// AI-50 (BP-07): the reviewer gets only the draft and evidence fields, is graded per failure mode
// on E3 (60 flawed, ≥50 good), uses a different prompt and tier from the writer, and a planted
// broken grader fails the run (AI-53). CI replays cassettes; the live bar is hand-run (D390).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { WRITER_SYSTEM, REVIEWER_RUBRIC, WRITER_TIER, REVIEWER_TIER } from "@/lib/agents/prompts";
import { runE3 } from "@/lib/agents/eval-replay";

describe("AI-50 reviewer calibrated on E3", () => {
  it("E3 has 10 flawed cases per failure mode and at least 50 good, with a manifest", () => {
    const cases = JSON.parse(readFileSync(path.join(ROOT, "tests", "evals", "E3", "reviewer", "cases.json"), "utf8")) as Array<{ kind: string; mode: string | null }>;
    const byMode: Record<string, number> = {};
    for (const c of cases.filter((x) => x.kind === "flawed")) byMode[c.mode!] = (byMode[c.mode!] ?? 0) + 1;
    expect(Object.values(byMode)).toEqual(Array(6).fill(10));
    expect(cases.filter((c) => c.kind === "good").length).toBeGreaterThanOrEqual(50);
    const m = JSON.parse(readFileSync(path.join(ROOT, "tests", "evals", "E3", "reviewer", "manifest.json"), "utf8"));
    expect(m.version).toBeTruthy();
    expect(m.case_ids).toHaveLength(cases.length);
  });

  it("a different prompt and tier from the writer", () => {
    expect(REVIEWER_RUBRIC).not.toBe(WRITER_SYSTEM);
    expect(REVIEWER_TIER).not.toBe(WRITER_TIER);
  });

  it("the replayed E3 run reports TPR and TNR and meets the bar; the broken grader fails", async () => {
    const r = await runE3({ grader: "reviewer", cassettesDir: "tests/evals/E3/reviewer/cassettes" });
    expect(r.liveCalls).toBe(0);
    expect(r.tpr).toBe(1);
    expect(r.tnr).toBeGreaterThanOrEqual(0.9);
    expect(r.ok).toBe(true);
    expect((await runE3({ grader: "always_pass" })).ok).toBe(false);
  });

  it("the generated sets are current (generator --check)", async () => {
    const { spawnSync } = await import("node:child_process");
    const res = spawnSync(process.execPath, [path.join(ROOT, "scripts", "evals", "generate_e2_e3.mjs"), "--check"], { encoding: "utf8" });
    expect(res.status, res.stderr).toBe(0);
  });
});
