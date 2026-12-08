// AI-53: evals that pass by accident. Every registered set's planted broken grader and its
// empty-response case make the run fail (a mutation test of the eval), and no golden-set case ID
// leaks into product code (prompts included).
//
// Module API this test fixes for the builder:
//   @/lib/evals/sets
//     loadSet(set) -> { cases: { id, expect: "pass" | "fail", input }[], grader(response) -> boolean,
//                       brokenGrader(response) -> boolean, replay(caseId, run) -> string | null }
//     (replay serves the set's authored cassettes; never a live model, R37)
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { EVALS_DIR, ROOT, readJson } from "../support/evals";
import { loadSet } from "@/lib/evals/sets";
import { runSet } from "@/lib/evals/runner";

type RegistrySet = { set: string; empty_case: string };
const sets = () => readJson<{ sets: RegistrySet[] }>(path.join(EVALS_DIR, "registry.json")).sets;

describe("AI-53 every set can fail", () => {
  it("each set passes with its real grader on its authored cassettes", async () => {
    // @spec: docs/spec/EVALS.md "Each set ships a planted broken grader and an empty-response case that must make the run fail (AI-53)"
    for (const s of sets()) {
      const set = loadSet(s.set);
      const r = await runSet({ set: s.set, cases: set.cases, grader: set.grader, replay: set.replay });
      expect(r.ok, `${s.set}: ${r.reasons.join("; ")}`).toBe(true);
    }
  });

  it("each set's planted broken grader fails the run", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Given the control \"bad draft\" fixture, then the eval fails (a mutation test of the eval)"
    for (const s of sets()) {
      const set = loadSet(s.set);
      expect(set.cases.some((c) => c.expect === "fail"), `${s.set} has a known-bad control`).toBe(true);
      const r = await runSet({ set: s.set, cases: set.cases, grader: set.brokenGrader, replay: set.replay });
      expect(r.ok, s.set).toBe(false);
    }
  });

  it("each set's empty-response case fails the run", async () => {
    // @spec: docs/spec/EVALS.md "an empty-response case that must make the run fail"
    for (const s of sets()) {
      const set = loadSet(s.set);
      const empty = (id: string, run: number) => (id === s.empty_case ? "" : set.replay(id, run));
      const target = set.cases.find((c) => c.id === s.empty_case);
      expect(target, `${s.set} empty case ${s.empty_case} is a case of the set`).toBeDefined();
      const r = await runSet({ set: s.set, cases: set.cases, grader: set.grader, replay: empty });
      expect(r.ok, s.set).toBe(false);
    }
  });

  it("no golden-set case ID appears in product code (golden answers never leak into prompts)", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Grep prompts for golden-set IDs"
    const ids = new Set<string>();
    for (const s of sets()) for (const id of readJson<{ case_ids: string[] }>(path.join(EVALS_DIR, s.set, "manifest.json")).case_ids) ids.add(id);
    expect(ids.size).toBeGreaterThan(0);
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : [path.join(d, f)]));
    const leaks: string[] = [];
    for (const f of walk(path.join(ROOT, "src")).filter((f) => !f.includes(`${path.sep}evals${path.sep}`))) {
      const text = readFileSync(f, "utf8");
      for (const id of ids) if (new RegExp(`\\b${id.replace(/[-]/g, "\\-")}\\b`).test(text)) leaks.push(`${path.relative(ROOT, f)}: ${id}`);
    }
    expect(leaks).toEqual([]);
  });
});
