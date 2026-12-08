// BP-24 Tier 2 (written with the code): likely-edit highlights on the E8 fixture set (D574),
// the "today ~N min" estimate, and the diff used for "Compare with a similar approved draft".
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { likelyEditSpans } from "@/lib/review/highlights";
import { reviewEstimate } from "@/lib/review/estimate";
import { wordDiff, similarity } from "@/lib/review/similar";

const fixture = JSON.parse(readFileSync(path.join(process.cwd(), "tests", "evals", "E8", "test-fixture.json"), "utf8")) as {
  label_source: string;
  cases: { id: string; draft: string; edited: string }[];
};

/** Positions in `draft` the edit changed: a plain character LCS, independent of the product code. */
function editedPositions(a: string, b: string): Set<number> {
  const n = a.length;
  const m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
      out.add(Math.min(i, n - 1));
      j++;
    } else {
      out.add(i);
      i++;
    }
  }
  return out;
}

describe("likely-edit highlights (F-S3-05, E8 test fixture)", () => {
  it("cover at least 60% of edited characters without highlighting most of the draft", () => {
    expect(fixture.label_source).toBe("test-fixture");
    let inside = 0;
    let total = 0;
    for (const c of fixture.cases) {
      const spans = likelyEditSpans(c.draft);
      const covered = spans.reduce((a, s) => a + (s.end - s.start), 0);
      expect(covered / c.draft.length, c.id).toBeLessThan(0.5);
      for (const p of editedPositions(c.draft, c.edited)) {
        total++;
        if (spans.some((s) => p >= s.start && p < s.end)) inside++;
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(inside / total).toBeGreaterThanOrEqual(0.6);
  });

  it("marks names and numbers and survives very short drafts", () => {
    for (const t of ["", "Hi", "Hi Dana,", "42", "   "]) expect(() => likelyEditSpans(t)).not.toThrow();
    expect(likelyEditSpans("Hi Dana, 40 people?").map((s) => s.kind)).toEqual(["name", "number"]);
  });
});

describe("today ~N min (F-S3-08)", () => {
  it("comes from the founder's own recent time per review, with a default before there is any", () => {
    expect(reviewEstimate({ pending: 12, recentSeconds: [60, 60, 60] })).toEqual({ minutes: 12, label: "today ~12 min" });
    expect(reviewEstimate({ pending: 0, recentSeconds: [60] }).minutes).toBe(0);
    expect(reviewEstimate({ pending: 5, recentSeconds: [] }).label).toMatch(/^today ~\d+ min$/);
    expect(reviewEstimate({ pending: 1, recentSeconds: [5] }).minutes).toBe(1);
  });
});

describe("similar approved draft (F-S3-16)", () => {
  it("diffs word by word and scores near drafts above far ones", () => {
    const a = "Hi Dana, saw Brightwell grew support to 40 people. Worth a chat?";
    const b = "Hi Marcus, saw Tallyhoo grew support to 45 people. Worth a chat?";
    const far = "Quarterly board deck attached; revenue figures are on slide four.";
    expect(similarity(a, b)).toBeGreaterThan(0.5);
    expect(similarity(a, far)).toBeLessThan(0.2);
    const parts = wordDiff(a, b);
    expect(parts.filter((p) => p.op === "del").map((p) => p.text).join(" ")).toMatch(/Dana.*Brightwell.*40/);
    expect(parts.filter((p) => p.op === "add").map((p) => p.text).join(" ")).toMatch(/Marcus.*Tallyhoo.*45/);
    expect(parts.filter((p) => p.op !== "add").map((p) => p.text).join("")).toBe(a);
  });
});
