/**
 * Agency billing (BP-33, F-S9-07, D663, Tier 2, R37). A monthly usage statement per client: counts
 * from the client's own meter, AI cost shown as information only (the client pays it with their own
 * key), and an invoice total from the agency's own fee lines only. Numbers are {YYYYMM}-{client}-{n}
 * with revisions v2, v3…; a disputed line keeps its original amount in an append-only adjustment.
 * No payment processing: the invoice is a file the agency sends themselves.
 */
import { writeCsv } from "@/lib/ui/csv";

export interface Meter {
  sends: number;
  researchRuns: number;
  meetings: number;
  aiCostUsd: number;
}
export interface FeeLine {
  id: string;
  label: string;
  amountUsd: number;
}
export interface Adjustment {
  lineId: string;
  originalAmountUsd: number;
  note: string;
  atMs: number;
}
export interface Statement {
  number: string;
  revision: string;
  client: string;
  month: string;
  tz: string;
  usage: { sends: number; researchRuns: number; meetings: number };
  aiCostUsd: number;
  aiCostNote: string;
  lines: FeeLine[];
  adjustments: Adjustment[];
  totalUsd: number;
}

export const AI_COST_NOTE = "paid with your own key, not billed";
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const cents = (n: number) => Math.round(n * 100) / 100;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "client";

export function buildStatement(o: { client: string; month: string; tz: string; meter: Meter; feeLines: FeeLine[]; existing: Statement[] }): Statement {
  const m = MONTH.exec(o.month);
  if (!m) throw new Error("Month must look like 2026-12.");
  const client = slug(o.client);
  const sameMonth = o.existing.filter((s) => s.client === client && s.month === o.month);
  const lines = o.feeLines.map((l) => ({ id: l.id, label: String(l.label).slice(0, 120), amountUsd: cents(Number(l.amountUsd) || 0) }));
  return {
    number: `${m[1]}${m[2]}-${client}-1`,
    revision: `v${sameMonth.length + 1}`,
    client,
    month: o.month,
    tz: o.tz,
    usage: { sends: o.meter.sends, researchRuns: o.meter.researchRuns, meetings: o.meter.meetings },
    aiCostUsd: cents(o.meter.aiCostUsd),
    aiCostNote: AI_COST_NOTE,
    lines,
    adjustments: [],
    totalUsd: cents(lines.reduce((a, l) => a + l.amountUsd, 0)),
  };
}

/** A disputed line: the original amount stays, and an adjustment records the dispute (append-only). */
export function disputeLine(s: Statement, o: { lineId: string; note: string; atMs: number }): Statement {
  const line = s.lines.find((l) => l.id === o.lineId);
  if (!line) throw new Error("That line is not on this statement.");
  return { ...s, adjustments: [...s.adjustments, { lineId: line.id, originalAmountUsd: line.amountUsd, note: o.note.slice(0, 500), atMs: o.atMs }] };
}

/** The statement as CSV through the shared safe writer (formula cells neutralised). */
export function statementCsv(s: Statement): string {
  const rows: string[][] = [
    ["Invoice", `${s.number} ${s.revision}`],
    ["Month", s.month],
    ["Emails sent", String(s.usage.sends)],
    ["Research runs", String(s.usage.researchRuns)],
    ["Meetings", String(s.usage.meetings)],
    ["AI cost (information)", `${s.aiCostUsd.toFixed(2)} USD, ${s.aiCostNote}`],
    ["Line", "Amount (USD)"],
    ...s.lines.map((l) => [l.label, l.amountUsd.toFixed(2)]),
    ...s.adjustments.map((a) => [`Disputed: ${s.lines.find((l) => l.id === a.lineId)?.label ?? a.lineId} (${a.note})`, a.originalAmountUsd.toFixed(2)]),
    ["Total", s.totalUsd.toFixed(2)],
  ];
  return writeCsv(rows);
}
