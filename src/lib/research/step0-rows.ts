/**
 * Step-0 customer rows (pure: no database, no DOM), used by step0.ts and the import preview.
 * Duplicates are found with a key set, so a 50,000-row file is checked in one pass instead of
 * comparing every row with every other row, and the check can pause between slices so a big
 * file never blocks the page (UI-68, SEC-32).
 */
import type { CsvParseResult } from "../import/csv";
import type { CompanyStage } from "../contracts/stage-config";
import { normalizeDomain } from "./domain";

export type CustomerKind = "best" | "lost" | "won";

export interface Customer {
  kind: CustomerKind;
  name: string;
  domain: string | null;
}

export const DUPLICATE_MESSAGE = "Already added";

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : null;
};

/** A typed name or website as a customer row; a value with a dot and no spaces is a website. */
export function customerOf(kind: CustomerKind, nameOrDomain: string): Customer | null {
  const t = text(nameOrDomain, 300);
  if (!t) return null;
  const domain = /[.]/.test(t) && !/\s/.test(t) ? normalizeDomain(t) : null;
  return { kind, name: domain ?? t, domain };
}

/** The same website, or (when neither has one) the same name, is the same customer. */
export function customerKey(c: Customer): string {
  return c.domain !== null ? `d:${c.domain}` : `n:${c.name.toLowerCase()}`;
}

export const sameCustomer = (a: Customer, b: Customer): boolean => customerKey(a) === customerKey(b);

const pick = (row: Record<string, string>, keys: string[]): string => {
  for (const [k, v] of Object.entries(row)) if (keys.includes(k.trim().toLowerCase()) && v.trim()) return v;
  return "";
};

export interface ImportRows {
  rows: Customer[];
  rejected: { line: number; reason: string }[];
}

/** Rows checked between two pauses when the caller asks for pauses (a big file on the page). */
export const ROWS_PER_SLICE = 2_000;

/**
 * Turn a parsed CSV into customer rows: every row is accepted or listed with its line and a
 * plain reason (never silently dropped). Rows already saved (`existing`) or repeated in the
 * file are "Already added". With `pause`, it stops every ROWS_PER_SLICE rows so the page stays
 * responsive (SEC-32: no main-thread task over 200 ms).
 */
export async function importRowsOf(
  parsed: Extract<CsvParseResult, { refused: false }>,
  kind: CustomerKind,
  existing: Customer[],
  pause?: () => Promise<void>,
): Promise<ImportRows> {
  const seen = new Set(existing.map(customerKey));
  const rejected = [...parsed.rejected];
  const rows: Customer[] = [];
  for (let i = 0; i < parsed.rows.length; i++) {
    if (pause && i > 0 && i % ROWS_PER_SLICE === 0) await pause();
    const row = parsed.rows[i];
    const line = i + 2; // the header is line 1
    const domain = pick(row, ["domain", "website", "url", "site"]);
    const name = pick(row, ["name", "company", "company name", "account"]);
    // A formula-looking name is kept as typed text (SEC-32): it is never evaluated here, and the
    // shared CSV writer neutralises it on export.
    const c = customerOf(kind, domain || name);
    if (!c) {
      rejected.push({ line, reason: "No company name or website in this row." });
      continue;
    }
    if (domain && !c.domain) {
      rejected.push({ line, reason: "The website in this row doesn't look right." });
      continue;
    }
    const named = name.trim() ? { ...c, name: name.trim().slice(0, 300) } : c;
    const key = customerKey(named);
    if (seen.has(key)) {
      rejected.push({ line, reason: DUPLICATE_MESSAGE });
      continue;
    }
    seen.add(key);
    rows.push(named);
  }
  return { rows, rejected: rejected.sort((a, b) => a.line - b.line) };
}

/** True when the saved list is enough for agent 16 (seed: 3 best and 3 lost; Series A+: 3 won). */
export function readyForPattern(stage: CompanyStage | null, customers: Customer[]): boolean {
  const n = (k: CustomerKind) => customers.filter((c) => c.kind === k).length;
  if (stage === "seed") return n("best") >= 3 && n("lost") >= 3;
  if (stage === "series_a_plus") return n("won") >= 3;
  return false;
}
