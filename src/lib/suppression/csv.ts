/**
 * Suppression CSV (F-S4-06, SEC-14, UI-28): a safe import preview and safe export cells. A cell
 * that a spreadsheet would run as a formula (= + - @, tab, carriage return) is never accepted as
 * an address on import and is prefixed with ' on export.
 */

export interface ImportPreview {
  accepted: Array<{ kind: "email" | "domain"; value: string }>;
  rejected: Array<{ line: number; value: string; reason: string }>;
}

const EMAIL = /^[^\s@,;<>"'=+]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const FORMULA = /^[=+\-@\t\r]/;
const MAX_ROWS = 10_000;

/** First field of a CSV line (quotes respected); the rest of the row is ignored. */
function firstField(line: string): string {
  const s = line.trim();
  if (!s.startsWith('"')) return s.split(",")[0].trim();
  let out = "";
  for (let i = 1; i < s.length; i++) {
    if (s[i] === '"') {
      if (s[i + 1] === '"') {
        out += '"';
        i++;
      } else break;
    } else out += s[i];
  }
  return out.trim();
}

export function previewImport(csvText: string): ImportPreview {
  const lines = (csvText ?? "").replace(/^﻿/, "").split(/\r?\n/).slice(0, MAX_ROWS + 1);
  const out: ImportPreview = { accepted: [], rejected: [] };
  const seen = new Set<string>();
  lines.forEach((raw, idx) => {
    // A formula is reported whole (its commas are part of it), so the founder sees what was refused.
    const value = FORMULA.test(raw.trim()) ? raw.trim() : firstField(raw);
    if (!value) return;
    if (idx === 0 && /^(email|e-mail|domain|address)$/i.test(value)) return;
    if (FORMULA.test(value)) {
      out.rejected.push({ line: idx + 1, value, reason: "Looks like a spreadsheet formula, not an address" });
      return;
    }
    const v = value.toLowerCase();
    const kind = EMAIL.test(v) ? "email" : DOMAIN.test(v) ? "domain" : null;
    if (!kind) {
      out.rejected.push({ line: idx + 1, value, reason: "Not an email address or a domain" });
      return;
    }
    if (seen.has(v)) return;
    seen.add(v);
    out.accepted.push({ kind, value: v });
  });
  return out;
}

/** One CSV cell that a spreadsheet shows as text, never runs. */
export function csvCell(v: string | null | undefined): string {
  let s = (v ?? "").replace(/[\r\n]+/g, " ");
  if (FORMULA.test(s)) s = `'${s}`;
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
