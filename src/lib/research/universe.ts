/**
 * Universe builder (BP-25, agent 1 at scale, F-S2-17). Runs only in the leader tab while the app
 * is open (JOB-44). Each batch reserves its estimate as job kind "discovery" first (stops at 80%
 * of the daily cap) and settles to the real cost; a refusal or a source outage stops the run and
 * keeps what was added. Dedupe is by domain, then by registry id: a registry-id match on another
 * domain is kept apart and opens a "Same company?" question, never merged (AI-42).
 * Universe rows stay out of the Accounts list: a count and a 50-per-page search.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { reserve, release, settle } from "../cost/reservation";
import { hostnameOf, isBlockedUrl } from "./denylist";
import { domainHash } from "../suppression/hash";

export interface UniverseCandidate {
  domain: string;
  name: string;
  registryIds?: { ch_number?: string; cik?: string };
  cheap?: { industry?: string; size_band?: string; region?: string };
}

export type UniverseBatch =
  | { status: "ok"; rows: UniverseCandidate[]; actualUsd: number }
  | { status: "down"; source: string }
  | { status: "empty" };

export interface UniverseDeps {
  batchEstimateUsd: number;
  fetchBatch(): Promise<UniverseBatch>;
}

export type UniverseStopReason = "discovery_paused" | "cost_cap" | "spend_paused" | "source_down";

export interface UniverseReview {
  domain: string;
  matchesDomain: string;
  reason: "registry_id";
}

export interface UniverseRunResult {
  status: "done" | "stopped";
  stopReason: UniverseStopReason | null;
  added: number;
  merged: number;
  review: UniverseReview[];
}

/** A run never loops forever on a source that keeps returning rows. */
export const UNIVERSE_MAX_BATCHES_PER_RUN = 500;
export const UNIVERSE_PAGE_SIZE = 50;
const QUESTION_DAYS = 7;
const DAY = 86_400_000;
const DOMAIN_RE = /^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$/;

/**
 * The universe key: the full host without "www." (not cut to the registrable domain, so
 * distinct companies on subdomains of one shared parent stay distinct rows).
 */
export function universeDomain(input: string): string | null {
  const raw = input.trim();
  if (raw === "" || raw.length > 2048 || /\s/.test(raw)) return null;
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  if (isBlockedUrl(url)) return null;
  const h = hostnameOf(url)?.replace(/^www\./, "") ?? null;
  return h && DOMAIN_RE.test(h) ? h : null;
}

interface BatchOutcome {
  added: number;
  merged: number;
  review: UniverseReview[];
}

async function addBatch(tx: PgClient, ws: string, rows: UniverseCandidate[], nowMs: number): Promise<BatchOutcome> {
  const out: BatchOutcome = { added: 0, merged: 0, review: [] };
  for (const c of rows) {
    const domain = typeof c.domain === "string" ? universeDomain(c.domain) : null;
    const name = typeof c.name === "string" ? c.name.trim().slice(0, 300) : "";
    if (!domain || !name) continue;
    const same = await tx.query("select 1 from accounts where workspace_id = $1 and domain_norm = $2", [ws, domain]);
    if (same.rows.length) {
      out.merged++;
      continue;
    }
    const ids = Object.entries(c.registryIds ?? {}).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].trim() !== "");
    let twin: { domain_norm: string; name: string } | undefined;
    for (const [k, v] of ids) {
      const t = await tx.query<{ domain_norm: string; name: string }>(
        `select domain_norm, name from accounts
          where workspace_id = $1 and (registry_ids @> jsonb_build_array($2::text) or registry_ids @> jsonb_build_object($3::text, $2::text))
          order by created_at limit 1`,
        [ws, v.trim(), k],
      );
      twin = t.rows[0];
      if (twin) break;
    }
    await tx.query(
      `insert into accounts (workspace_id, domain_norm, domain_hash, name, registry_ids, tier, universe_light)
       values ($1, $2, $3, $4, $5::jsonb, 'D', true)`,
      [ws, domain, await domainHash(tx, domain), name, JSON.stringify(ids.map(([, v]) => v.trim()))],
    );
    out.added++;
    if (twin) {
      out.review.push({ domain, matchesDomain: twin.domain_norm, reason: "registry_id" });
      await tx.query(
        `insert into agent_questions (workspace_id, question, options, safe_default, expires_at, unlocks)
         values ($1, $2, $3::jsonb, 'keep_apart', to_timestamp($4 / 1000.0), $5)`,
        [
          ws,
          `Same company? ${twin.name} (${twin.domain_norm}) and ${name} (${domain}) share a registry number. Are they one company?`,
          JSON.stringify([
            { id: "same", label: "Yes" },
            { id: "keep_apart", label: "No" },
          ]),
          nowMs + QUESTION_DAYS * DAY,
          `dedupe:company:${twin.domain_norm}:${domain}`,
        ],
      );
    }
  }
  return out;
}

export async function runUniverseBuilder(db: Db, deps: UniverseDeps, opts: { ws: string; nowMs: number; zone: string }): Promise<UniverseRunResult> {
  const result: UniverseRunResult = { status: "done", stopReason: null, added: 0, merged: 0, review: [] };
  if (db.readOnly) return result;
  const stop = (reason: UniverseStopReason): UniverseRunResult => ({ ...result, status: "stopped", stopReason: reason });
  for (let i = 0; i < UNIVERSE_MAX_BATCHES_PER_RUN; i++) {
    const r = await reserve(db, { ws: opts.ws, kind: "discovery", usd: deps.batchEstimateUsd, nowMs: opts.nowMs, zone: opts.zone });
    if (!r.ok) return stop(r.code);
    let batch: UniverseBatch;
    try {
      batch = await deps.fetchBatch();
    } catch (e) {
      await release(db, r.ledgerId);
      throw e;
    }
    if (batch.status !== "ok") {
      await release(db, r.ledgerId);
      return batch.status === "down" ? stop("source_down") : result;
    }
    await settle(db, r.ledgerId, batch.actualUsd);
    const w = await db.writeOnce(`universe.batch:${r.ledgerId}`, (tx) => addBatch(tx, opts.ws, batch.rows, opts.nowMs));
    if (w.result) {
      result.added += w.result.added;
      result.merged += w.result.merged;
      result.review.push(...w.result.review);
    }
  }
  return result;
}

export async function universeCount(db: Db, ws: string): Promise<number> {
  const r = await db.query<{ n: number }>("select count(*)::int as n from accounts where workspace_id = $1 and status = 'universe' and universe_light", [ws]);
  return r.rows[0].n;
}

export interface UniverseSearchRow {
  accountId: string;
  domain: string;
  name: string;
}

export async function searchUniverse(
  db: Db,
  ws: string,
  opts: { query?: string; page: number },
): Promise<{ rows: UniverseSearchRow[]; total: number; pageSize: typeof UNIVERSE_PAGE_SIZE }> {
  const page = Number.isInteger(opts.page) && opts.page >= 1 ? opts.page : 1;
  const q = opts.query?.trim().toLowerCase() ?? "";
  const like = q ? `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  const where = `workspace_id = $1 and status = 'universe' and universe_light and ($2::text is null or domain_norm like $2 or lower(name) like $2)`;
  const total = await db.query<{ n: number }>(`select count(*)::int as n from accounts where ${where}`, [ws, like]);
  const rows = await db.query<{ id: string; domain_norm: string; name: string }>(
    `select id, domain_norm, name from accounts where ${where} order by domain_norm limit $3 offset $4`,
    [ws, like, UNIVERSE_PAGE_SIZE, (page - 1) * UNIVERSE_PAGE_SIZE],
  );
  return {
    rows: rows.rows.map((r) => ({ accountId: r.id, domain: r.domain_norm, name: r.name })),
    total: total.rows[0].n,
    pageSize: UNIVERSE_PAGE_SIZE,
  };
}
