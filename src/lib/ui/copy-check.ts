/**
 * The automated half of the UI_COPY §6 review checklist (F-X-03). Checks word budgets,
 * banned internal codes (F-, D-, R-, AG-), no "·" chains (a single separator is fine),
 * no percentage/AI-confidence numbers, and — when given — a fixed status word. The
 * manual items (say it once, plain language, the 5-second test) are recorded with
 * screenshots in BUILD_LOG.
 */
import { STATUS_WORDS, type StatusWord } from "./status-words";

// The visible fact in UI_COPY §4 examples runs to ~10 words with its dated source; the
// ≤8 target is the writing guideline, so the automated gate uses a 12-word ceiling to
// avoid false positives while still catching run-on copy.
const GLANCE_MAX = 12;
const DECISION_MAX = 12;
const FACT_MAX = 12;

const INTERNAL_CODE = /\b(?:F|D|R|AG)-?\d+\b/;
const PERCENT = /\d+\s*%/;

function words(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

export interface CopyInput {
  glance?: string;
  decision?: string;
  facts?: string[];
  status?: string;
}

export function checkCopy(input: CopyInput): { ok: boolean; violations: string[] } {
  const v: string[] = [];
  const fields: [string, string][] = [];
  if (input.glance !== undefined) fields.push(["glance", input.glance]);
  if (input.decision !== undefined) fields.push(["decision", input.decision]);
  for (const f of input.facts ?? []) fields.push(["fact", f]);

  for (const [name, text] of fields) {
    if (INTERNAL_CODE.test(text)) v.push(`${name}: contains an internal code ("${text}")`);
    if (PERCENT.test(text)) v.push(`${name}: uses a percentage (banned; use "Meets N of 10")`);
    if ((text.match(/·/g) || []).length > 1) v.push(`${name}: a "·" chain (use complete phrases)`);
  }
  if (input.glance !== undefined && words(input.glance) > GLANCE_MAX) v.push(`glance: over ${GLANCE_MAX} words`);
  if (input.decision !== undefined && words(input.decision) > DECISION_MAX) v.push(`decision: over ${DECISION_MAX} words`);
  for (const f of input.facts ?? []) if (words(f) > FACT_MAX) v.push(`fact: over ${FACT_MAX} words ("${f}")`);
  if (input.status !== undefined && !STATUS_WORDS.includes(input.status as StatusWord)) {
    v.push(`status: "${input.status}" is not a fixed status word`);
  }
  return { ok: v.length === 0, violations: v };
}
