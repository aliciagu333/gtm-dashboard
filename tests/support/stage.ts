// BP-04b test support (tests-ahead draft). Expected values come from the docs, never from the
// code under test: the STAGE_PLAYBOOKS tables are parsed here so a seed file that drifts from
// the doc fails (KPI "Stage defaults that differ from STAGE_PLAYBOOKS: 0").
import { readFileSync } from "node:fs";
import type { Db } from "./db";
import type { ActionContext } from "../../src/lib/db/action";
import type { CompanyStage } from "../../src/lib/contracts/stage-config";

export const STAGES: readonly CompanyStage[] = ["pre_seed", "seed", "series_a_plus"];

/** SCREENS_SPEC §2 step 3: the traction answer maps one-to-one to a stage. */
export const TRACTION: Record<"no_customers" | "customers_1_30" | "repeatable", CompanyStage> = {
  no_customers: "pre_seed",
  customers_1_30: "seed",
  repeatable: "series_a_plus",
};

/** The prompt's sales-cycle table (D168): days / days / times. */
export const SLIP_DEFAULTS = {
  lt_1m: { slip_no_next_step_days: 4, slip_no_meeting_days: 7, slip_close_date_moves: 1 },
  "1_3m": { slip_no_next_step_days: 5, slip_no_meeting_days: 10, slip_close_date_moves: 1 },
  "3_6m": { slip_no_next_step_days: 7, slip_no_meeting_days: 14, slip_close_date_moves: 2 },
  "6m_plus": { slip_no_next_step_days: 10, slip_no_meeting_days: 21, slip_close_date_moves: 2 },
} as const;
export type SalesCycle = keyof typeof SLIP_DEFAULTS;

let seq = 0;
/** A fresh idempotency id per user action (a repeat of the same id is a no-op, UI-91). */
export const idem = (label = "act"): string => `${label}-${++seq}`;

export async function wsId(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export async function ownerCtx(db: Db): Promise<ActionContext> {
  return { role: "owner", ws: await wsId(db), actorId: null };
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).rows[0].n);
}

export const auditRows = (db: Db) => count(db, "select 1 from audit_log");
export const changeCounter = (db: Db) => db.changeCounter();

// ---------------------------------------------------------------------------------------
// STAGE_PLAYBOOKS parsing (the doc is the source of truth for the seed files).
// ---------------------------------------------------------------------------------------
const PLAYBOOKS = readFileSync("docs/design/STAGE_PLAYBOOKS.md", "utf8");

function section(n: number): string {
  const start = PLAYBOOKS.indexOf(`\n## ${n}. `);
  const end = PLAYBOOKS.indexOf(`\n## ${n + 1}. `, start + 1);
  return PLAYBOOKS.slice(start, end === -1 ? undefined : end);
}

function tableRows(text: string): string[][] {
  return text
    .split("\n")
    .filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
}

export interface DocCriterion {
  position: number;
  label: string;
  /** Only pre-seed marks required criteria in STAGE_PLAYBOOKS §2; seed and Series A+ take AGENTS §4. */
  requiredInDoc: boolean;
}

/** STAGE_PLAYBOOKS §2 rows 1–10 for each stage (columns: pre-seed, seed, Series A+). */
export function docCriteria(): Record<CompanyStage, DocCriterion[]> {
  const rows = tableRows(section(2)).filter((r) => /^\d+$/.test(r[0]));
  const out: Record<CompanyStage, DocCriterion[]> = { pre_seed: [], seed: [], series_a_plus: [] };
  rows.forEach((r) => {
    STAGES.forEach((stage, i) => {
      const cell = r[i + 1];
      const requiredInDoc = /\*\*required\*\*/.test(cell);
      // "(L)" marks a judgment call in the doc; the UI never shows internal codes (UI_COPY §3 rule 6).
      const label = cell.replace(/\s*—\s*\*\*required\*\*/, "").replace(/\s*\(L\)/, "").trim();
      out[stage].push({ position: Number(r[0]), label, requiredInDoc });
    });
  });
  return out;
}

/** AGENTS §4 "Required criteria (default)". */
export const REQUIRED: Record<CompanyStage, number[]> = { pre_seed: [1, 4, 6], seed: [1, 6], series_a_plus: [1, 9] };

/**
 * Freshness windows that STAGE_PLAYBOOKS §2 states in the criterion itself
 * ("≤90 days", "≤60 days", "≤12 mo" / "≤12 months"). Other criteria have no window in the doc;
 * the seed gives them a positive window of its own (checked only for > 0).
 */
export function docWindows(): Record<CompanyStage, Record<number, number>> {
  const out: Record<CompanyStage, Record<number, number>> = { pre_seed: {}, seed: {}, series_a_plus: {} };
  for (const stage of STAGES) {
    for (const c of docCriteria()[stage]) {
      const d = c.label.match(/≤\s*(\d+)\s*days/);
      const m = c.label.match(/≤\s*12\s*mo(nths)?/);
      if (d) out[stage][c.position] = Number(d[1]);
      else if (m) out[stage][c.position] = 365;
    }
  }
  return out;
}

/** STAGE_PLAYBOOKS §9 "Locked (all stages)" column, by area (empty cells and "—" dropped). */
export function docLocked(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of tableRows(section(9))) {
    if (r[0] === "Area") continue;
    const locked = r[2];
    if (locked && locked !== "—") out[r[0]] = locked;
  }
  return out;
}

/**
 * STAGE_PLAYBOOKS §5 default sequences, as (day, channel) steps. Series A+ gives no fixed
 * steps, only "3–5 contacts, staggered, 21–28 days".
 */
export const DOC_SEQUENCE = {
  pre_seed: [
    { day: 0, channel: "email" },
    { day: 2, channel: "linkedin_connect_note" },
    { day: 5, channel: "email" },
    { day: 9, channel: "linkedin_message" },
    { day: 14, channel: "email" },
  ],
  seed: [
    { day: 1, channel: "email" },
    { day: 2, channel: "linkedin_connect_note" },
    { day: 4, channel: "email" },
    { day: 8, channel: "email" },
    { day: 10, channel: "linkedin_message" },
    { day: 15, channel: "email", optional: true },
  ],
  series_a_plus: { contacts: { min: 3, max: 5 }, spanDays: { min: 21, max: 28 } },
} as const;

/**
 * STAGE_PLAYBOOKS §7 decision rules (all "L": is_judgment true, shown as "our estimate").
 * Key names are the stage_rules keys the tests fix for BP-04b (BP-05b reads
 * pre_seed reframe_after_accounts, D171; BP-19 edits them, D543).
 */
export const DOC_DECISION_RULES: Record<CompanyStage, Record<string, number>> = {
  pre_seed: {
    reframe_after_accounts: 80, // "Reframe after 2 batches (~80 accounts) with 0 positive replies"
    kill_after_accounts: 400, // "kill at ~400 with 0 replies"
    stop_interviewing_no_new_need: 3, // "3 in a row with no new need"
  },
  seed: {
    min_meetings_per_100: 2, // "<2 meetings/100 after 200 accounts"
    change_after_accounts: 200,
    min_held_to_qualified_pct: 40, // "held→qualified <40% → tighten ICP"
    min_qualified_to_won_pct: 15, // "qualified→won <15% after 10 opps"
    narrative_after_opps: 10,
    segment_shift_multiple: 2, // "One segment ≥2x meetings/100 → shift 70% of volume there"
    segment_shift_volume_pct: 70,
  },
  series_a_plus: {
    min_held_to_stage1_pct: 40, // "held→stage 1 <40% → tighten ICP"
    coverage_short_weeks: 2, // "Coverage short 2 weeks → pull from watch list"
  },
};
