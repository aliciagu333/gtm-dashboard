#!/usr/bin/env node
// Weekly data-safety drill (BP-13b, D480, D482): backup → wipe → restore → compare, plus the one
// reply-capture test email to the founder's own test address (GC-J1). No AI call, no spend.
//
//   node scripts/drills/weekly.mjs           dry run on the fakes (no network call); what CI runs
//   node scripts/drills/weekly.mjs --live    prints how Alicia runs it on her own accounts: the
//                                            live drill needs her Google sign-in, so it runs from
//                                            the app's drill page in her browser, never from here.
import { tsImport } from "tsx/esm/api";

const live = process.argv.includes("--live");
if (live) {
  console.log(
    "The live weekly drill needs your own Google sign-in, so it runs by hand in your browser: " +
      "follow docs/ops/RUNBOOK.md, Data-safety drills, Weekly drill. It emails only your own test address.",
  );
  process.exit(0);
}

const { runWeeklyDrill } = await tsImport("../../src/lib/drills/weekly.ts", import.meta.url);
const report = await runWeeklyDrill({ mode: "dry_run" });
for (const s of report.steps) console.log(`${s.ok ? "ok  " : "FAIL"} ${s.name}${s.detail ? ` (${s.detail})` : ""}`);
console.log(`live calls: ${report.liveCalls} · AI calls: ${report.aiCalls} · emails: ${report.emails.map((e) => `${e.to} via ${e.path}`).join(", ")}`);
process.exit(report.ok ? 0 : 1);
