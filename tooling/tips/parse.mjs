// BP-24 (F-S1-14, D573): reads the tip rows of docs/content/TIPS.md. Shared by the generator
// (tips-gen.mjs) and the hand-run source check (tips-check.mjs). No network here.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
export const TIPS_MD = path.join(ROOT, "docs", "content", "TIPS.md");
export const HIDDEN_JSON = path.join(ROOT, "docs", "content", "tips-hidden.json");

export function readTips() {
  return readFileSync(TIPS_MD, "utf8")
    .split("\n")
    .filter((l) => l.startsWith("| TIP-"))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .map(([id, type, text, sourceLabel, url, date, tier]) => ({ id, type, text, sourceLabel, url, date, tier }));
}

/** Tip ids whose source no longer resolves (written only by tips:check). */
export function readHidden() {
  if (!existsSync(HIDDEN_JSON)) return [];
  return JSON.parse(readFileSync(HIDDEN_JSON, "utf8")).hidden.map((h) => h.id);
}
