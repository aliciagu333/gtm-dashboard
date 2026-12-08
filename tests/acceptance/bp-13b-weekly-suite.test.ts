// BP-13b acceptance: the weekly live drill script runs on the fakes with no live call (D480),
// the drill suite runs on all three engines inside verify:full (CC-35), and the runbook has an
// entry for each drill's real-world equivalent.
import { describe, it, expect, vi, afterEach } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { runWeeklyDrill } from "../../src/lib/drills/weekly";

/** The report the weekly drill returns (src/lib/drills/weekly.ts, D480). */
interface WeeklyDrillReport {
  mode: "dry_run" | "live";
  ok: boolean;
  steps: Array<{ name: string; ok: boolean; detail?: string }>;
  liveCalls: number;
  aiCalls: number;
  emails: Array<{ to: string; path: string }>;
}

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const testRecipients: string[] = JSON.parse(read("tooling/test-recipients.json")).recipients;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("BP-13b weekly drill, three-engine suite and runbook", () => {
  // @spec: prompts/BP-13b-data-safety-drills.md "Given the weekly drill script on the fakes Then it completes without any live call and the live email path is the GC-J1 test address only."
  it("the weekly drill on the fakes: backup → wipe → restore → compare passes with no live call, no AI call, and one email to the founder's own test address via GC-J1", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      throw new Error(`live call attempted during a dry run: ${String(input)}`);
    });
    const report = (await runWeeklyDrill({ mode: "dry_run" })) as WeeklyDrillReport;
    expect(report.mode).toBe("dry_run");
    expect(report.ok).toBe(true);
    expect(report.steps.map((s) => s.name)).toEqual(["backup", "wipe", "restore", "compare", "reply_capture_test_email"]);
    expect(report.steps.every((s) => s.ok)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(report.liveCalls).toBe(0);
    expect(report.aiCalls).toBe(0);
    expect(report.emails).toHaveLength(1);
    expect(report.emails[0].path).toBe("GC-J1");
    expect(testRecipients).toContain(report.emails[0].to);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "no email to any person in `people`, and no AI call, so no spend"
  it("the weekly drill script refuses any recipient but the founder's own test address and never imports the AI client", async () => {
    await expect(runWeeklyDrill({ mode: "dry_run", testAddress: "dana@example.com" })).rejects.toThrow();
    const scriptDir = path.join(root, "scripts", "drills");
    expect(existsSync(scriptDir)).toBe(true);
    const scripts = readdirSync(scriptDir).filter((f) => f.startsWith("weekly"));
    expect(scripts.length).toBeGreaterThan(0);
    for (const f of [...scripts.map((s) => `scripts/drills/${s}`), "src/lib/drills/weekly.ts"]) {
      const src = read(f);
      expect(src).not.toMatch(/lib\/ai\/|anthropic/i);
      // A live run is opt-in only; the default is the dry run on the fakes.
      if (f.startsWith("scripts/")) expect(src).toMatch(/--live/);
    }
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Given the drill suite Then it runs on Chromium, WebKit and Firefox inside `verify:full` (CC-35)."
  it("the drill suite has all 10 drills and runs on Chromium, WebKit and Firefox in the verify:full e2e rung", () => {
    const dir = path.join(root, "tests", "drills");
    const specs = readdirSync(dir).filter((f) => f.endsWith(".spec.ts"));
    const tags = new Set<number>();
    for (const f of specs) for (const m of read(`tests/drills/${f}`).matchAll(/@drill:(\d+)/g)) tags.add(Number(m[1]));
    expect([...tags].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const cfg = read("playwright.config.ts");
    // The drills are inside the Playwright run (testDir or a project covers tests/drills).
    expect(cfg).toMatch(/tests\/drills/);
    for (const engine of ["chromium", "firefox", "webkit"]) expect(cfg).toMatch(new RegExp(`name:\\s*"${engine}"`));
    // verify:full's e2e rung runs the whole Playwright config (no path filter that would drop the drills).
    expect(read("tooling/verify.mjs")).toMatch(/e2e:\s*\["playwright test"\]/);
  });

  // @spec: prompts/BP-13b-data-safety-drills.md "Runbook entries for each drill's real-world equivalent."
  it("the runbook has an entry for each drill's real-world equivalent", () => {
    const runbook = read("docs/ops/RUNBOOK.md");
    const entries: Array<[string, RegExp]> = [
      ["Safari purge", /Safari/i],
      ["stale backup", /older backup|stale backup/i],
      ["corrupt backup", /corrupt|damaged|truncated/i],
      ["interrupted backup", /interrupted|closed mid-upload|mid-upload/i],
      ["Drive full", /Drive (is )?full/i],
      ["device quota", /storage (is )?full|quota/i],
      ["opt-out after backup", /opt-out/i],
      ["crash mid-send", /crash/i],
      ["sign-in client disabled", /sign-in client|SEC-48/i],
      ["two devices", /two devices/i],
      ["weekly drill", /weekly drill/i],
    ];
    const missing = entries.filter(([, re]) => runbook.search(re) < 0).map(([n]) => n);
    expect(missing).toEqual([]);
  });
});
