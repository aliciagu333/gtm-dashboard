// BP-24 (F-S1-14, D573): the hand-run source check (`pnpm tips:check`, online; before a
// release and weekly). CI and the app never fetch a source. A source that does not resolve is
// written to docs/content/tips-hidden.json, and `pnpm tips:gen` then hides that tip until its
// source is replaced with a live T1-T3 page carrying the same fact.
import { writeFileSync } from "node:fs";
import { HIDDEN_JSON, readTips } from "./parse.mjs";

async function resolves(url) {
  for (const method of ["HEAD", "GET"]) {
    try {
      const r = await fetch(url, { method, redirect: "follow", signal: AbortSignal.timeout(15000) });
      if (r.ok) return true;
    } catch {
      // try the next method
    }
  }
  return false;
}

const tips = readTips();
const byUrl = new Map();
for (const t of tips) byUrl.set(t.url, [...(byUrl.get(t.url) ?? []), t.id]);
const dead = [];
for (const [url, ids] of byUrl) if (!(await resolves(url))) for (const id of ids) dead.push({ id, url });
const checkedOn = new Date().toISOString().slice(0, 10); // eslint-disable-line no-restricted-syntax -- tooling, not domain code
writeFileSync(HIDDEN_JSON, JSON.stringify({ checkedOn, hidden: dead }, null, 2) + "\n");
console.log(`tips:check: ${byUrl.size} sources, ${dead.length} tips hidden. Now run pnpm tips:gen.`);
