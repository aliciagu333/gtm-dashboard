#!/usr/bin/env node
// BP-10 live first-value benchmark (D430, D432). Alicia runs this once with her own Claude key
// to measure the real p90 time to 3 ranked accounts on the 20 benchmark companies
// (tests/first_value/companies.json). CI never runs it: CI replays tests/first_value/fixtures.
//
// It prints its budget first, then refuses to start without the founder's own key (R37: her key,
// her spend, nothing else is added). Nothing is sent to anyone: first value writes preview drafts
// into a throwaway in-memory database that is closed after each company.
//
// Run: ANTHROPIC_API_KEY=... node tooling/first-value-live.mjs
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PER_COMPANY_USD = 0.75; // FIRST_VALUE_BUDGET_USD in src/lib/first-value/run.ts
const COMPANIES = 20;

console.log(
  `First-value live benchmark. Budget: at most $${(PER_COMPANY_USD * COMPANIES).toFixed(2)} ` +
    `(${COMPANIES} companies x $${PER_COMPANY_USD.toFixed(2)} each), usually far less.`,
);

const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
if (!apiKey.trim()) {
  console.error("Refusing to start: set ANTHROPIC_API_KEY to your own Claude key and run it again.");
  process.exit(2);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync("pnpm", ["exec", "tsx", "tests/first_value/live.ts"], { cwd: root, stdio: "inherit", env: process.env });
process.exit(r.status ?? 1);
