// BP-20 test support (tests-ahead draft): small synthetic inputs for the eval harness. Labels
// here are marked `test-fixture` (D553): Claude never writes founder labels (EVALS §1 rule 3),
// so nothing built from these can mark a judge validated.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const EVALS_DIR = path.join(ROOT, "tests", "evals");
export const DAY = 86_400_000;
export const T0 = Date.parse("2026-12-07T15:00:00Z");

export const readJson = <T = unknown>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;
export const manifestOf = (set: string) => {
  const p = path.join(EVALS_DIR, set, "manifest.json");
  return existsSync(p) ? readJson<{ set: string; version: string; case_ids: string[]; counts: Record<string, number>; label_source: string }>(p) : null;
};

/** n items whose fixture label is `label(i)`; source "test-fixture". */
export function fixtureLabels(n: number, label: (i: number) => boolean) {
  return Array.from({ length: n }, (_, i) => ({ itemId: `item-${i}`, label: label(i), source: "test-fixture" as const }));
}
/** Verdicts that agree with the labels except on the listed indexes. */
export function verdictsFrom(labels: { itemId: string; label: boolean }[], flip: number[] = []) {
  return labels.map((l, i) => ({ itemId: l.itemId, verdict: flip.includes(i) ? !l.label : l.label }));
}

/** A cassette object as stored on disk (D551). */
export function cassette(over: Record<string, unknown> = {}) {
  return {
    key: "k",
    promptVersion: "writer-v3",
    promptHash: "ph-1",
    modelId: "claude-sonnet-5-5",
    inputHash: "ih-1",
    kind: "authored",
    recordedAt: "2026-12-01T00:00:00.000Z",
    response: { text: "{\"ok\":true}" },
    ...over,
  };
}

/** Epoch ms -> ISO-8601 UTC string, without `new Date` (lint bans it outside src/lib/clock). */
export function isoAt(ms: number): string {
  const days = Math.floor(ms / DAY);
  const rem = ms - days * DAY;
  // civil-from-days (H. Hinnant)
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  const h = Math.floor(rem / 3_600_000), mi = Math.floor((rem % 3_600_000) / 60_000), s = Math.floor((rem % 60_000) / 1000);
  return `${p(y, 4)}-${p(m)}-${p(d)}T${p(h)}:${p(mi)}:${p(s)}.${p(rem % 1000, 3)}Z`;
}
