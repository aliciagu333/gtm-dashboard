// BP-05b test support (tests-ahead draft). Seeds the state the Accounts screen reads: a stage
// (BP-04b), step 0 and accounts with criterion checks (BP-05a), segments with their hypothesis
// and kill signal (DATA_MODEL §3b), and "first touches" for the pre-seed floor (D171).
//
// There are no sends before BP-12, so a first touch is seeded the way BP-12b will record it:
// the account moves approved -> in_sequence ("first step sent", DATA_MODEL §4) with a history
// row. BP-05a's state-machine trigger rejects that move until BP-12b builds its guard (D169),
// so the fixture writes it with triggers off (`session_replication_role = replica`): state
// setup only, never product code.
import type { Db } from "./db";
import type { ActionContext } from "../../src/lib/db/action";
import type { CompanyStage } from "../../src/lib/contracts/stage-config";
import { completeStep0, daysAgo, idem, insertClaim, insertSource, setChecks, withStage, type CheckSpec } from "./research-engine";
import { upsertAccount } from "../../src/lib/research/accounts";
import { readStageRules } from "../../src/lib/stage/config";
import { saveDefaults } from "../../src/lib/stage/actions";

export { count, daysAgo, idem, ownerCtx, wsId } from "./research-engine";

/** A workspace at `stage`, with step 0 done unless `step0: false`. */
export async function seedWorkspace(db: Db, stage: CompanyStage, opts: { step0?: boolean } = {}): Promise<ActionContext> {
  const ctx = await withStage(db, stage);
  if (opts.step0 !== false) await completeStep0(db, ctx, stage);
  return ctx;
}

export interface SegmentSeed {
  hypothesis: string;
  keepKillRule?: string;
  killSignal?: string;
  state?: "active" | "keep" | "reframe" | "killed";
}

/** A segment row (raw insert: state setup only; BP-05a's step 0 writes the pre-seed one). */
export async function addSegment(db: Db, ws: string, s: SegmentSeed): Promise<string> {
  const r = await db.raw.query<{ id: string }>(
    // created_at strictly after the previous segment, so the board's order (oldest first) is the
    // order added even when the clock has not moved between two inserts.
    `insert into segments (workspace_id, stage, hypothesis, keep_kill_rule, kill_signal, state, created_at)
     values ($1, (select current_stage from workspaces where id = $1), $2, $3, $4, $5,
             greatest(now(), (select max(created_at) + interval '1 millisecond' from segments where workspace_id = $1)))
     returning id`,
    [
      ws,
      s.hypothesis,
      s.keepKillRule ?? "Keep it if 2 of the first 80 accounts agree to a call; rethink it if none do.",
      s.killSignal ?? "No positive reply after about 80 accounts",
      s.state ?? "active",
    ],
  );
  return r.rows[0].id;
}

/** The segment step 0 wrote (pre-seed hypothesis). */
export async function onlySegment(db: Db, ws: string): Promise<string> {
  const r = await db.query<{ id: string }>("select id from segments where workspace_id = $1 order by created_at limit 1", [ws]);
  if (!r.rows[0]) throw new Error("no segment: step 0 did not write one");
  return r.rows[0].id;
}

export interface AccountSeed {
  domain: string;
  name?: string;
  segmentId?: string | null;
  checks?: CheckSpec[];
  tier?: "A" | "B" | "C" | "D";
  /** Adds one met claim from a second, independent host (so evidence strength is Strong). */
  secondHost?: boolean;
  /** Signal kind of the freshest met source (D161): news, hiring, funding, launch, docs, github. */
  signal?: "news" | "hiring" | "funding" | "launch" | "docs" | "github";
}

/** One account through BP-05a's real upsert, then its segment, checks and tier. */
export async function addAccount(db: Db, ctx: ActionContext, a: AccountSeed): Promise<string> {
  const r = await upsertAccount(db, ctx, { domain: a.domain, name: a.name ?? a.domain.split(".")[0], idempotencyId: idem("acct") });
  if (!r.ok || !r.data) throw new Error(`account ${a.domain}: ${r.ok ? "no id" : r.message}`);
  const id = (r.data as { accountId: string }).accountId;
  if (a.segmentId) await db.raw.query("update accounts set segment_id = $2 where id = $1", [id, a.segmentId]);
  if (a.checks) {
    const seeded = await setChecks(db, ctx.ws, id, a.checks, a.domain);
    const firstMet = seeded.find((c) => c.sourceId);
    if (a.signal && firstMet?.sourceId) await db.raw.query("update sources set signal = $2 where id = $1", [firstMet.sourceId, a.signal]);
    if (a.secondHost && firstMet) {
      const src = await insertSource(db, ctx.ws, {
        url: `https://independent-news.example/story/${a.domain}`,
        published_at: daysAgo(3),
        snapshot_text: `A report says ${a.domain} is growing its operations team.`,
      });
      const claim = await insertClaim(db, ctx.ws, src, { subject: a.domain, quote: `${a.domain} is growing its operations team` });
      // Re-point a second met criterion (or the first, if it is the only one) at the independent source.
      const other = seeded.filter((c) => c.sourceId)[1] ?? firstMet;
      await db.raw.query("update criterion_checks set claim_id = $3 where account_id = $1 and criterion_id = $2", [id, other.criterionId, claim]);
    }
  }
  if (a.tier) await db.raw.query("update accounts set tier = $2 where id = $1", [id, a.tier]);
  return id;
}

/** `n` accounts in a segment, named acct-<k>.example, with a varying number of met criteria. */
export async function addAccounts(db: Db, ctx: ActionContext, n: number, segmentId: string | null, prefix = "acct"): Promise<string[]> {
  const ids: string[] = [];
  for (let k = 0; k < n; k++) {
    const met = k % 11; // 0..10 met, the rest unknown
    const checks: CheckSpec[] = [...Array(met).fill("met"), ...Array(10 - met).fill("unknown")];
    ids.push(await addAccount(db, ctx, { domain: `${prefix}-${k}.example`, segmentId, checks }));
  }
  return ids;
}

/**
 * Records a first touch (DATA_MODEL §4 "approved → in_sequence | first step sent") the way
 * BP-12b will: status in_sequence plus a history row. Triggers are off for this write only,
 * because BP-12b has not built the guard yet (D169, D171).
 */
export async function seedFirstTouch(db: Db, ws: string, accountId: string, at: string = daysAgo(1)): Promise<void> {
  await db.raw.query("set session_replication_role = replica");
  try {
    await db.raw.query("update accounts set status = 'in_sequence' where id = $1", [accountId]);
    await db.raw.query(
      `insert into account_status_history (workspace_id, account_id, "from", "to", reason, at)
       values ($1, $2, 'approved', 'in_sequence', 'first step sent (test fixture)', $3)`,
      [ws, accountId, at],
    );
  } finally {
    await db.raw.query("set session_replication_role = origin");
  }
}

/** First touches for the first `n` of `ids`. */
export async function seedFirstTouches(db: Db, ws: string, ids: string[], n: number): Promise<void> {
  for (const id of ids.slice(0, n)) await seedFirstTouch(db, ws, id);
}

/** The pre-seed reframe floor, read through BP-04b's stage_rules (default 80, D171). */
export async function reframeFloor(db: Db, ws: string): Promise<number> {
  const rules = await readStageRules(db, ws);
  return Number(rules.reframe_after_accounts.value);
}

/** Lowers the floor through BP-04b's real edit, so floor tests need few accounts. */
export async function setReframeFloor(db: Db, ctx: ActionContext, value: number): Promise<void> {
  const r = await saveDefaults(db, ctx, { edit: { kind: "rule", key: "reframe_after_accounts", value }, idempotencyId: idem("floor") });
  if (!r.ok) throw new Error(`floor: ${r.message}`);
}

/** Text a founder could read: every string value of a row, recursively (for "no number" scans). */
export function visibleStrings(x: unknown): string[] {
  if (typeof x === "string") return [x];
  if (Array.isArray(x)) return x.flatMap(visibleStrings);
  if (x && typeof x === "object") return Object.values(x as Record<string, unknown>).flatMap(visibleStrings);
  return [];
}

/** Banned in anything shown for match or confidence (F-S2-02, F-S2-03, UI-59). */
export const SCORE_WORDS = /%|\bscore\b|\bconfidence\b|\bprobability\b|\b\d+\s*\/\s*10\b|\b\d+\.\d+\b/i;

/**
 * `n` accounts in one statement (for volume tests, UI-92): bulk-<k>.example, each with
 * 0..10 met criteria (k mod 11) on one shared sourced claim. Raw SQL: state setup only.
 */
export async function seedBulkAccounts(db: Db, ctx: ActionContext, n: number, segmentId: string | null = null): Promise<void> {
  const src = await insertSource(db, ctx.ws, { url: "https://bulk.example/evidence", published_at: daysAgo(5) });
  const claim = await insertClaim(db, ctx.ws, src, { subject: "bulk.example" });
  await db.raw.query(
    `insert into accounts (workspace_id, domain_norm, name, segment_id)
     select $1, 'bulk-' || g || '.example', 'Bulk ' || g, $3 from generate_series(1, $2::int) g`,
    [ctx.ws, n, segmentId],
  );
  await db.raw.query(
    `insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at)
     select a.workspace_id, a.id, c.id, 'met', $2, $3::timestamptz, now()
       from accounts a
       join icp_criteria c on c.rubric_id = (
              select ac.rubric_id from agent_configs ac join workspaces w on w.id = ac.workspace_id and w.current_stage = ac.stage
               where ac.workspace_id = $1 order by ac.version desc limit 1)
      where a.workspace_id = $1 and a.domain_norm like 'bulk-%'
        and c.position <= (substring(a.domain_norm from 'bulk-([0-9]+)')::int % 11)`,
    [ctx.ws, claim, daysAgo(5)],
  );
}
