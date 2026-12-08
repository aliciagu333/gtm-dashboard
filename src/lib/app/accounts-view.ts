/**
 * Accounts screen e2e fixtures (client-only, BP-05b). Runs only when Playwright set
 * window.__GTM_E2E__ (never in normal use), after BP-04b's seedStageForE2E set the stage.
 * Step 0 goes through BP-05a's REAL actions; the rest is state setup the product cannot reach
 * yet (accounts with criterion checks and their sourced cards, segments, first touches), written
 * set-based the way tests/support/accounts.ts and tests/support/research-engine.ts seed them, so
 * the page is ready in about a second even with 2,000 accounts.
 *
 * Idempotent across reloads: step 0 runs only when it is not done, segments are found by their
 * hypothesis before one is added, and all account rows (with checks, tiers, owners, signals
 * and first touches) are written in ONE transaction that is skipped once any account exists.
 *
 * There are no sends before BP-12, so a first touch is seeded the way BP-12b will record it
 * (approved -> in_sequence plus a history row) with triggers off for that write only (D169,
 * D171), exactly as the tests' seedFirstTouch does.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import type { E2EConfig } from "./fakes-bridge";
import { runAction, type ActionContext } from "@/lib/db/action";
import { saveHypothesis, addStep0Customer, confirmPattern } from "@/lib/research/step0";
import { domainHash } from "@/lib/suppression/hash";

type Fixture = NonNullable<E2EConfig["accounts"]>;

/** The three segments of the board fixture (tests/acceptance/bp-05b-segment-board.test.ts). */
const SEGMENTS = [
  { hypothesis: "Seed fintechs with a new head of finance", killSignal: "No meetings after 200 accounts" },
  { hypothesis: "Logistics firms hiring operations analysts", killSignal: "Fewer than 2 meetings per 100 accounts" },
  { hypothesis: "Clinics moving off paper intake", killSignal: "No replies from clinic owners after 100 accounts" },
] as const;
const KEEP_KILL = "Keep it if 2 of the first 80 accounts agree to a call; rethink it if none do.";
const KILL_SIGNAL = "No positive reply after about 80 accounts";
/** The owner's user id when the membership has none yet (as the list-rank fixture does). */
const OWNER_UID = "00000000-0000-4000-8000-0000000000aa";

/** UI-93 / UI-62 corpus: right-to-left, CJK, emoji, zero-width and override names. */
const INTL_NAMES = [
  "Acme",
  "acme 2",
  "Acme 10",
  "Ärzte GmbH",
  "Zeta",
  'שלום בע"מ',
  "شركة النور",
  "東京テック",
  "🚀 Rocket Co",
  "Acme​ Labs",
  "‮gnp.exe Acme",
];

interface AccountSpec {
  domain: string;
  name: string;
  segmentId: string | null;
  /** Criteria 1..met are met (with a sourced card); the rest are unknown. */
  met: number;
  /** Age of every met card in days; default min(5, half the criterion's window), as "met". */
  ageDays?: number;
  tier?: "A" | "B" | "C" | "D";
  ownedByYou?: boolean;
  /** Signal kind of the first met source (D161). */
  signal?: "news" | "hiring" | "funding" | "launch" | "docs" | "github";
  /** Re-points criterion 2 at a met card from a second, independent host (Strong). */
  secondHost?: boolean;
  /** First touch this many days ago (in_sequence + a history row). */
  touchedDaysAgo?: number;
}

/** The active rubric's criteria (newest config version of the current stage). */
const ACTIVE_CRITERIA = `
  select c.id, c.position, c.freshness_days
    from icp_criteria c
    join agent_configs a on a.rubric_id = c.rubric_id
    join workspaces w on w.id = a.workspace_id and w.current_stage = a.stage
   where a.workspace_id = $1
     and a.version = (select max(version) from agent_configs x where x.workspace_id = a.workspace_id and x.stage = a.stage)`;

const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
const pad2 = (k: number) => String(k).padStart(2, "0");

export async function seedAccountsForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  const fixture = cfg.accounts;
  if (!fixture || fixture === "no_step0") return; // no_step0: the stage only, nothing else
  if (await hasAny(db, "select 1 from accounts where workspace_id = $1 limit 1", ws)) return;
  const stageRow = await db.query<{ s: CompanyStage | null }>("select current_stage as s from workspaces where id = $1", [ws]);
  const stage = stageRow.rows[0]?.s;
  if (!stage) return; // BP-04b's setup did not set a stage: nothing to seed against

  await ensureStep0(db, ws, stage);
  const specs = await specsFor(db, ws, fixture);
  if (specs === "bulk") return seedBulk(db, ws, 2000);
  const hashes = await Promise.all(specs.map((s) => domainHash(db.raw, s.domain)));
  await seedAction(db, ws, `e2e-seed-accounts:${ws}`, async (tx) => {
    await ensureOwnerUid(tx, ws, specs);
    await insertAccounts(tx, ws, specs, hashes);
  });
}

/**
 * One e2e seeding write through the action wrapper (BR-3): a fixed idempotency id makes a
 * reload a no-op, and the in-transaction re-check skips it if a second tab seeded meanwhile.
 */
async function seedAction(db: Db, ws: string, idempotencyId: string, write: (tx: PgClient) => Promise<void>): Promise<void> {
  const r = await runAction(db, ownerCtx(ws), {
    name: "e2e.seed.accounts",
    idempotencyId,
    subject: ws,
    run: async (tx) => {
      const again = await tx.query("select 1 from accounts where workspace_id = $1 limit 1", [ws]);
      if (again.rows.length === 0) await write(tx);
      return null;
    },
  });
  if (!r.ok) throw new Error(`e2e accounts seed: ${r.message}`);
}

async function hasAny(db: Db, sql: string, ws: string): Promise<boolean> {
  return (await db.query(sql, [ws])).rows.length > 0;
}

/** Step 0 through BP-05a's real actions, as the tests' completeStep0 does (fixed ids: a reload is a no-op). */
async function ensureStep0(db: Db, ws: string, stage: CompanyStage): Promise<void> {
  const done = await db.query<{ d: boolean }>("select step0_done($1) as d", [ws]);
  if (done.rows[0]?.d) return;
  const ctx = ownerCtx(ws);
  const must = (r: { ok: boolean; message?: string }) => {
    if (!r.ok) throw new Error(`step 0: ${r.message ?? "refused"}`);
  };
  if (stage === "pre_seed") {
    must(
      await saveHypothesis(db, ctx, {
        customerType: "small accounting firms",
        problem: "month-end reconciliation takes days",
        evidence: "job posts asking for reconciliation analysts",
        keepKillRule: KEEP_KILL,
        idempotencyId: `e2e-step0-hyp:${ws}`,
      }),
    );
    return;
  }
  const kinds = stage === "seed" ? (["best", "best", "best", "lost", "lost", "lost"] as const) : (["won", "won", "won"] as const);
  let i = 0;
  for (const kind of kinds) {
    i++;
    must(await addStep0Customer(db, ctx, { kind, nameOrDomain: `customer${i}.example`, idempotencyId: `e2e-step0-c${i}:${ws}` }));
  }
  must(await confirmPattern(db, ctx, { facts: [{ text: "Uses a self-serve help center", confirmed: true }], idempotencyId: `e2e-step0-pat:${ws}` }));
}

/** A segment by hypothesis, added if missing (state setup, like the tests' addSegment), through the wrapper. */
async function ensureSegment(db: Db, ws: string, hypothesis: string, killSignal = KILL_SIGNAL): Promise<string> {
  const have = await db.query<{ id: string }>("select id from segments where workspace_id = $1 and hypothesis = $2 order by created_at limit 1", [ws, hypothesis]);
  if (have.rows[0]) return have.rows[0].id;
  const res = await runAction(db, ownerCtx(ws), {
    name: "e2e.seed.segment",
    idempotencyId: `e2e-seed-segment:${ws}:${hypothesis}`,
    subject: ws,
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
    // created_at strictly after the previous segment, so the board's order is the seeding order
    // even when the clock has not moved between two inserts.
    `insert into segments (workspace_id, stage, hypothesis, keep_kill_rule, kill_signal, state, created_at)
     values ($1, (select current_stage from workspaces where id = $1), $2, $3, $4, 'active',
             greatest(now(), (select max(created_at) + interval '1 millisecond' from segments where workspace_id = $1)))
     returning id`,
    [ws, hypothesis, KEEP_KILL, killSignal],
      );
      return r.rows[0].id;
    },
  });
  if (!res.ok) throw new Error(`e2e segment seed: ${res.message}`);
  if (res.data) return res.data;
  const again = await db.query<{ id: string }>("select id from segments where workspace_id = $1 and hypothesis = $2 order by created_at limit 1", [ws, hypothesis]);
  return again.rows[0].id;
}

/** The segment step 0 wrote (pre-seed hypothesis). */
async function step0Segment(db: Db, ws: string): Promise<string> {
  const r = await db.query<{ id: string }>("select id from segments where workspace_id = $1 order by created_at limit 1", [ws]);
  if (!r.rows[0]) throw new Error("no segment: step 0 did not write one");
  return r.rows[0].id;
}

/** `n` accounts <prefix>-<k>.example with k mod 11 met criteria (the tests' addAccounts). */
function numbered(n: number, prefix: string, segmentId: string | null, extra: Partial<AccountSpec> = {}): AccountSpec[] {
  return Array.from({ length: n }, (_, k) => ({ domain: `${prefix}-${k}.example`, name: `${prefix}-${k}`, segmentId, met: k % 11, ...extra }));
}

async function specsFor(db: Db, ws: string, fixture: Exclude<Fixture, "no_step0">): Promise<AccountSpec[] | "bulk"> {
  switch (fixture) {
    case "three_segments": {
      const ids: string[] = [];
      for (const s of SEGMENTS) ids.push(await ensureSegment(db, ws, s.hypothesis, s.killSignal));
      return [...numbered(40, "fin", ids[0]), ...numbered(12, "log", ids[1])];
    }
    case "list":
    case "list_long": {
      const seg = await ensureSegment(db, ws, "Seed fintechs");
      const out: AccountSpec[] = [
        { domain: "anvil.example", name: "Anvil", segmentId: seg, met: 9, ageDays: 5, secondHost: true, signal: "funding", tier: "A", ownedByYou: true, touchedDaysAgo: 3 },
        { domain: "birch.example", name: "Birch", segmentId: seg, met: 7, ageDays: 5, signal: "hiring", tier: "B", ownedByYou: true, touchedDaysAgo: 45 },
        { domain: "cobalt.example", name: "Cobalt", segmentId: seg, met: 0, ageDays: 5, tier: "D" },
      ];
      if (fixture === "list_long") {
        for (let k = 1; k <= 60; k++) out.push({ domain: `filler-${pad2(k)}.example`, name: `Filler ${pad2(k)}`, segmentId: seg, met: 1, ageDays: 5 });
      }
      return out;
    }
    case "preseed_floor":
    case "preseed_below": {
      const seg = await step0Segment(db, ws);
      return numbered(fixture === "preseed_floor" ? 80 : 79, "ps", seg, { touchedDaysAgo: 1 });
    }
    case "intl_names": {
      const seg = await ensureSegment(db, ws, "Seed fintechs");
      return INTL_NAMES.map((name, k) => ({ domain: `intl-${pad2(k + 1)}.example`, name, segmentId: seg, met: (k % 4) + 1 }));
    }
    case "triage": {
      const seg = await ensureSegment(db, ws, "Seed fintechs");
      const out: AccountSpec[] = [];
      for (let k = 1; k <= 4; k++) out.push({ domain: `triage-${k}.example`, name: `Triage ${k}`, segmentId: seg, met: 6, ageDays: 5 });
      for (let k = 1; k <= 2; k++) out.push({ domain: `sending-${k}.example`, name: `Sending ${k}`, segmentId: seg, met: 6, ageDays: 5, touchedDaysAgo: 2 });
      return out;
    }
    case "bulk_2000":
      return "bulk";
  }
}

/** The list-rank fixture's owner: the Owner membership's user id, set when it has none. */
async function ensureOwnerUid(tx: PgClient, ws: string, specs: AccountSpec[]): Promise<void> {
  if (!specs.some((s) => s.ownedByYou)) return;
  await tx.query(
    "update memberships set user_id = $2 where workspace_id = $1 and role = 'owner' and user_id is null",
    [ws, OWNER_UID],
  );
}

/**
 * Accounts with one criterion check per active criterion: criteria 1..met are "met" with a
 * card (a source whose stored snapshot holds the quote, and a found excerpt), the rest
 * "unknown" with none — what the tests' setChecks writes, set-based.
 */
async function insertAccounts(tx: PgClient, ws: string, specs: AccountSpec[], hashes: string[]): Promise<void> {
  const domains = specs.map((s) => s.domain);
  await tx.query(
    `insert into accounts (workspace_id, domain_norm, domain_hash, name, segment_id, tier, owner_user_id)
     select $1, t.domain, t.hash, t.name, t.seg, t.tier,
            case when t.mine then (select user_id from memberships where workspace_id = $1 and role = 'owner' limit 1) end
       from unnest($2::text[], $3::text[], $4::text[], $5::uuid[], $6::text[], $7::boolean[]) as t(domain, hash, name, seg, tier, mine)`,
    [ws, domains, hashes, specs.map((s) => s.name), specs.map((s) => s.segmentId), specs.map((s) => s.tier ?? null), specs.map((s) => !!s.ownedByYou)],
  );
  // One source per met check: https://<domain>/evidence/<position>, dated inside its window.
  await tx.query(
    `with crit as (${ACTIVE_CRITERIA})
     insert into sources (workspace_id, url, host, kind, provenance, outcome, media_type, snapshot_text, content_hash,
                          size_bytes, lang, truncated, fetched_at, published_at)
     select $1, 'https://' || t.domain || '/evidence/' || c.position, t.domain, 'web_page', 'search', 'ok', 'text/plain',
            'On this page: criterion ' || c.position || ' evidence for ' || t.domain || ' stated plainly here. More text follows.',
            'sha256-e2e-' || t.domain || '-' || c.position, 80, 'en', false, now(),
            now() - make_interval(days => case when t.age >= 0 then t.age else least(5, c.freshness_days / 2) end)
       from unnest($2::text[], $3::int[], $4::int[]) as t(domain, met, age)
       join crit c on c.position <= t.met`,
    [ws, domains, specs.map((s) => s.met), specs.map((s) => s.ageDays ?? -1)],
  );
  // The card for each: its quote is in the snapshot (excerpt found, with offsets and a check time).
  await tx.query(
    `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, stated_or_inferred, excerpt_found,
                                  source_id, quote_start, quote_end, checked_at)
     select $1, s.host, 'company_name', 'Acme reconciles invoices by hand.', q.quote, 'stated', true,
            s.id, strpos(s.snapshot_text, q.quote) - 1, strpos(s.snapshot_text, q.quote) - 1 + length(q.quote), now()
       from sources s
       cross join lateral (select substring(s.snapshot_text from '^On this page: (.*)\\. More text follows\\.$') as quote) q
      where s.workspace_id = $1 and s.host = any($2::text[]) and s.content_hash like 'sha256-e2e-%'`,
    [ws, domains],
  );
  await tx.query(
    `with crit as (${ACTIVE_CRITERIA})
     insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at)
     select $1, a.id, c.id, case when e.id is null then 'unknown' else 'met' end, e.id, s.published_at, now()
       from accounts a
       cross join crit c
       left join sources s on s.workspace_id = $1 and s.content_hash = 'sha256-e2e-' || a.domain_norm || '-' || c.position
       left join evidence_claims e on e.source_id = s.id
      where a.workspace_id = $1 and a.domain_norm = any($2::text[])`,
    [ws, domains],
  );
  for (const s of specs) {
    if (s.signal) {
      await tx.query("update sources set signal = $3 where workspace_id = $1 and content_hash = $2", [ws, `sha256-e2e-${s.domain}-1`, s.signal]);
    }
    if (s.secondHost && s.met > 0) await addSecondHost(tx, ws, s);
  }
  // First touches last, with triggers off for this write only (BP-12b builds the guard, D169).
  const touched = specs.filter((s) => s.touchedDaysAgo !== undefined);
  if (touched.length > 0) {
    await tx.query("set local session_replication_role = replica");
    const tDomains = touched.map((s) => s.domain);
    await tx.query("update accounts set status = 'in_sequence' where workspace_id = $1 and domain_norm = any($2::text[])", [ws, tDomains]);
    await tx.query(
      `insert into account_status_history (workspace_id, account_id, "from", "to", reason, at)
       select $1, a.id, 'approved', 'in_sequence', 'first step sent (test fixture)', now() - make_interval(days => t.days)
         from unnest($2::text[], $3::int[]) as t(domain, days)
         join accounts a on a.workspace_id = $1 and a.domain_norm = t.domain`,
      [ws, tDomains, touched.map((s) => s.touchedDaysAgo!)],
    );
    await tx.query("set local session_replication_role = origin");
  }
}

/** A met card from an independent host on criterion 2 (or 1 if only one is met), so strength is Strong. */
async function addSecondHost(tx: PgClient, ws: string, s: AccountSpec): Promise<void> {
  const quote = `${s.domain} is growing its operations team`;
  const snapshot = `A report says ${s.domain} is growing its operations team.`;
  const src = await tx.query<{ id: string }>(
    `insert into sources (workspace_id, url, host, kind, provenance, outcome, media_type, snapshot_text, content_hash,
                          size_bytes, lang, truncated, fetched_at, published_at)
     values ($1, $2, 'independent-news.example', 'web_page', 'search', 'ok', 'text/plain', $3, $4, 80, 'en', false, now(),
             now() - make_interval(days => 3)) returning id`,
    [ws, `https://independent-news.example/story/${s.domain}`, snapshot, `sha256-e2e-indep-${s.domain}`],
  );
  const claim = await tx.query<{ id: string }>(
    `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, stated_or_inferred, excerpt_found,
                                  source_id, quote_start, quote_end, checked_at)
     values ($1, $2, 'company_name', 'Acme reconciles invoices by hand.', $3, 'stated', true, $4,
             strpos($5::text, $3::text) - 1, strpos($5::text, $3::text) - 1 + length($3::text), now()) returning id`,
    [ws, s.domain, quote, src.rows[0].id, snapshot],
  );
  const position = s.met >= 2 ? 2 : 1;
  await tx.query(
    `with crit as (${ACTIVE_CRITERIA})
     update criterion_checks k set claim_id = $3
       from accounts a, crit c
      where a.workspace_id = $1 and a.domain_norm = $2 and k.account_id = a.id and k.criterion_id = c.id and c.position = $4`,
    [ws, s.domain, claim.rows[0].id, position],
  );
}

/** `n` accounts in one statement on one shared card (the tests' seedBulkAccounts, UI-92). */
async function seedBulk(db: Db, ws: string, n: number): Promise<void> {
  await seedAction(db, ws, `e2e-seed-bulk:${ws}`, async (tx) => {
    const snapshot = "Acme is hiring a second operations analyst to reconcile invoices by hand.";
    const quote = "hiring a second operations analyst to reconcile invoices by hand";
    const src = await tx.query<{ id: string }>(
      `insert into sources (workspace_id, url, host, kind, provenance, outcome, media_type, snapshot_text, content_hash,
                            size_bytes, lang, truncated, fetched_at, published_at)
       values ($1, 'https://bulk.example/evidence', 'bulk.example', 'web_page', 'search', 'ok', 'text/plain', $2,
               'sha256-e2e-bulk', 80, 'en', false, now(), now() - make_interval(days => 5)) returning id`,
      [ws, snapshot],
    );
    const claim = await tx.query<{ id: string }>(
      `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, stated_or_inferred, excerpt_found,
                                    source_id, quote_start, quote_end, checked_at)
       values ($1, 'bulk.example', 'company_name', 'Acme reconciles invoices by hand.', $2, 'stated', true, $3,
               strpos($4::text, $2::text) - 1, strpos($4::text, $2::text) - 1 + length($2::text), now()) returning id`,
      [ws, quote, src.rows[0].id, snapshot],
    );
    await tx.query(
      `insert into accounts (workspace_id, domain_norm, name, segment_id)
       select $1, 'bulk-' || g || '.example', 'Bulk ' || g, null from generate_series(1, $2::int) g`,
      [ws, n],
    );
    await tx.query(
      `with crit as (${ACTIVE_CRITERIA})
       insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at)
       select a.workspace_id, a.id, c.id, 'met', $2, now() - make_interval(days => 5), now()
         from accounts a
         join crit c on c.position <= (substring(a.domain_norm from 'bulk-([0-9]+)')::int % 11)
        where a.workspace_id = $1 and a.domain_norm like 'bulk-%'`,
      [ws, claim.rows[0].id],
    );
  });
}
