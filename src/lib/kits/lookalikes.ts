/**
 * Lookalike accounts fed back to prospecting (F-S6-11, D604). LOOKALIKE.send is Tier 1 (research
 * spend): the estimate writes no account; only the founder's confirm adds the companies as
 * `universe` accounts through BP-25's universe insert path (dedupe by domain) after each domain
 * is checked against suppression first, and queues one research batch for them. Over the daily
 * cost cap, or before step 0, the confirm is refused with the reason and nothing is added.
 * Nothing is ever sent.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { budgetStatus, capReachedMessage, nextResetMs } from "../cost/reservation";
import { perAccountUsd } from "../cost/estimate";
import { isSuppressedTarget } from "../suppression/check";
import { jobKey, CURRENT_JOB_SCHEMA_VERSION } from "../jobs/queue";
import { STEP0_FIRST } from "../research/batch";

export interface LookalikeCandidate {
  domain: string;
  name: string;
}
export type SkipReason = "suppressed" | "already_listed" | "duplicate" | "not_a_domain";
export interface LookalikeEstimate {
  estimateId: string;
  accounts: number;
  usd: number;
  skipped: Array<{ domain: string; reason: SkipReason }>;
}

interface StoredEstimate {
  id: string;
  rows: LookalikeCandidate[];
  usd: number;
  status: "estimated" | "confirmed";
}

export const MAX_LOOKALIKES = 50;
export const LOOKALIKE_MESSAGES = {
  none: "Add at least one company: one per line, domain then name.",
  tooMany: `Add up to ${MAX_LOOKALIKES} companies at a time.`,
  unknownEstimate: "That estimate isn't here any more. Make a new one.",
  queued: (n: number) => `${n} ${n === 1 ? "company" : "companies"} queued for research.`,
} as const;

const DOMAIN_RE = /^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$/;

/** The universe key (as BP-25): the full host, lower-case, without "www.". */
export function lookalikeDomain(input: string): string | null {
  const raw = input.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0].replace(/^www\./, "");
  return DOMAIN_RE.test(raw) && !/(^|\.)(linkedin\.com|lnkd\.in)$/.test(raw) ? raw : null;
}

/** "domain, name" per line (the lookalike artifact's body). */
export function parseCandidates(body: string): LookalikeCandidate[] {
  const out: LookalikeCandidate[] = [];
  for (const line of body.split("\n")) {
    const [d, ...rest] = line.split(",");
    const domain = lookalikeDomain(d ?? "");
    if (domain) out.push({ domain, name: rest.join(",").trim() || domain.split(".")[0] });
  }
  return out;
}

async function lookalikeKit(db: Db, ws: string, kitId: string): Promise<{ meetingId: string } | null> {
  const r = await db.query<{ meeting_id: string }>("select meeting_id from meeting_kits where id = $1 and workspace_id = $2", [kitId, ws]);
  return r.rows[0] ? { meetingId: r.rows[0].meeting_id } : null;
}

/** LOOKALIKE.send step 1: the estimate (what would be added, what is skipped, research cost). Adds no account. */
export async function estimateLookalikes(
  db: Db,
  ctx: ActionContext,
  input: { kitId: string; candidates: LookalikeCandidate[]; nowMs: number },
): Promise<ActionResult<LookalikeEstimate>> {
  const kit = await lookalikeKit(db, ctx.ws, input.kitId);
  const list = Array.isArray(input.candidates) ? input.candidates : [];
  const skipped: LookalikeEstimate["skipped"] = [];
  const rows: LookalikeCandidate[] = [];
  const seen = new Set<string>();
  for (const c of list.slice(0, MAX_LOOKALIKES * 2)) {
    const domain = lookalikeDomain(typeof c?.domain === "string" ? c.domain : "");
    if (!domain) {
      skipped.push({ domain: String(c?.domain ?? ""), reason: "not_a_domain" });
      continue;
    }
    if (seen.has(domain)) {
      skipped.push({ domain, reason: "duplicate" });
      continue;
    }
    seen.add(domain);
    // Suppression first (GC-D3): a suppressed domain is never added.
    if (await isSuppressedTarget(db, { domain })) {
      skipped.push({ domain, reason: "suppressed" });
      continue;
    }
    const have = await db.query("select 1 from accounts where workspace_id = $1 and domain_norm = $2", [ctx.ws, domain]);
    if (have.rows.length) {
      skipped.push({ domain, reason: "already_listed" });
      continue;
    }
    rows.push({ domain, name: (typeof c.name === "string" ? c.name.trim() : "").slice(0, 300) || domain.split(".")[0] });
  }
  const usd = Math.round(rows.length * perAccountUsd() * 100) / 100;
  const estimate: StoredEstimate = { id: crypto.randomUUID(), rows, usd, status: "estimated" };
  const r = await runAction(db, ctx, {
    name: "lookalike.estimate",
    idempotencyId: `lookalike.estimate:${estimate.id}`,
    input: rows,
    subject: input.kitId,
    validate: () => (!kit ? "That kit isn't in this workspace." : rows.length === 0 ? LOOKALIKE_MESSAGES.none : rows.length > MAX_LOOKALIKES ? LOOKALIKE_MESSAGES.tooMany : true),
    run: async (tx) => {
      await tx.query(
        `insert into kit_artifacts (workspace_id, meeting_id, kind, data) values ($1, $2, 'lookalikes', jsonb_build_object('estimate', $3::jsonb))
         on conflict (meeting_id, kind) do update set data = kit_artifacts.data || jsonb_build_object('estimate', $3::jsonb), updated_at = now()`,
        [ctx.ws, kit!.meetingId, JSON.stringify(estimate)],
      );
      return { estimateId: estimate.id, accounts: rows.length, usd, skipped };
    },
  });
  return r;
}

type UniverseModule = {
  runUniverseBuilder(
    db: Db,
    deps: { batchEstimateUsd: number; fetchBatch(): Promise<{ status: "ok"; rows: LookalikeCandidate[]; actualUsd: number } | { status: "empty" }> },
    opts: { ws: string; nowMs: number; zone: string },
  ): Promise<{ status: string; stopReason: string | null; added: number }>;
};

/**
 * BP-25's universe insert path, loaded at run time (BP-25 may merge after BP-27; until then a
 * confirm is refused with a plain reason and nothing is added).
 */
async function universeModule(): Promise<UniverseModule | null> {
  try {
    const name = ["universe"][0];
    return (await import(`../research/${name}`)) as UniverseModule;
  } catch {
    return null;
  }
}

/** LOOKALIKE.send step 2: the founder confirms the estimate. */
export async function confirmLookalikes(
  db: Db,
  ctx: ActionContext,
  input: { estimateId: string; idempotencyId: string; nowMs: number; zone?: string },
): Promise<ActionResult<{ added: number; queued: number }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const zone = input.zone ?? "UTC";
  const a = await db.query<{ meeting_id: string; estimate: StoredEstimate }>(
    "select meeting_id, data->'estimate' as estimate from kit_artifacts where workspace_id = $1 and kind = 'lookalikes' and data->'estimate'->>'id' = $2",
    [ctx.ws, input.estimateId],
  );
  const row = a.rows[0];
  if (!row) return { ok: false, code: "invalid", message: LOOKALIKE_MESSAGES.unknownEstimate };
  if (row.estimate.status === "confirmed") return { ok: true, applied: false, data: { added: 0, queued: 0 } };

  // Research spend: refused with the reason before anything is added (cost cap, AI-21).
  const st = await budgetStatus(db, ctx.ws, { nowMs: input.nowMs, zone });
  if (st.spendPaused || st.spentUsd + row.estimate.usd > st.capUsd) {
    return { ok: false, code: "invalid", message: st.message ?? capReachedMessage(st.capUsd, nextResetMs(input.nowMs, zone), zone) };
  }
  const step0 = await db.query<{ ok: boolean }>("select step0_done($1) as ok", [ctx.ws]);
  if (!step0.rows[0]?.ok) return { ok: false, code: "invalid", message: STEP0_FIRST };

  // Suppression again at confirm time (a domain may have opted out since the estimate).
  const rows: LookalikeCandidate[] = [];
  for (const c of row.estimate.rows) if (!(await isSuppressedTarget(db, { domain: c.domain }))) rows.push(c);

  const universe = await universeModule();
  if (!universe) return { ok: false, code: "invalid", message: "Adding companies to research isn't available in this version yet." };
  let sent = false;
  const added = await universe.runUniverseBuilder(
    db,
    {
      batchEstimateUsd: 0,
      fetchBatch: async () => {
        if (sent) return { status: "empty" };
        sent = true;
        return { status: "ok", rows, actualUsd: 0 };
      },
    },
    { ws: ctx.ws, nowMs: input.nowMs, zone },
  );
  if (added.status === "stopped") return { ok: false, code: "invalid", message: st.message ?? capReachedMessage(st.capUsd, nextResetMs(input.nowMs, zone), zone) };

  return runAction(db, ctx, {
    name: "lookalike.confirm",
    idempotencyId: input.idempotencyId,
    input: input.estimateId,
    subject: row.meeting_id,
    run: async (tx) => {
      const ids = await tx.query<{ id: string }>(
        "select id from accounts where workspace_id = $1 and status = 'universe' and domain_norm = any($2::text[]) order by id",
        [ctx.ws, rows.map((r) => r.domain)],
      );
      const accountIds = ids.rows.map((r) => r.id);
      if (accountIds.length) {
        const payload = { accountIds, requestId: `lookalike:${input.estimateId}` };
        await tx.query(
          `insert into jobs (workspace_id, kind, payload, schema_version, idempotency_key, run_after, status, attempts, max_attempts)
           values ($1, 'research', $2::jsonb, $3, $4, to_timestamp($5::double precision / 1000), 'queued', 0, 3)
           on conflict (workspace_id, idempotency_key) do nothing`,
          [ctx.ws, JSON.stringify(payload), CURRENT_JOB_SCHEMA_VERSION, jobKey("research", ctx.ws, payload), input.nowMs],
        );
      }
      await tx.query(
        "update kit_artifacts set data = jsonb_set(data, '{estimate,status}', '\"confirmed\"'), updated_at = now() where workspace_id = $1 and meeting_id = $2 and kind = 'lookalikes'",
        [ctx.ws, row.meeting_id],
      );
      return { added: added.added, queued: accountIds.length };
    },
  });
}
