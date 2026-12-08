/**
 * ENRICH.key and ENRICH.run (BP-30, D630, Tier 1). Paid enrichment runs only with the founder's own
 * key, never re-runs automatically, and never uses a vendor whose data is LinkedIn-derived (GC-G1).
 * The key lives in the local key store under `vendor:<id>` (never in the database or a backup,
 * SEC-52). A run shows its estimate first, reserves it against the daily cap before any vendor call
 * (BP-03d), stops at a refused key without retrying or reserving, and stores what it found as
 * sources with provenance `vendor:<id>` plus evidence claims. A unique (account, vendor, kind) row
 * means an account is enriched once.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext } from "@/lib/db/action";
import { KeyStore, type KvBackend } from "@/lib/ai/keystore";
import { reserve, settle, release } from "@/lib/cost/reservation";
import { isCleared, type EnrichVendor } from "./vendors";
import { enrichAccounts, type EnrichedAccount } from "./adapter";

export interface EnrichDeps {
  vendors: readonly EnrichVendor[];
  keyBackend: KvBackend;
  zone?: string;
}
export type EnrichCode = "not_listed" | "no_key" | "needs_estimate" | "already_run" | "over_cap" | "key_rejected" | "failed" | "invalid" | "forbidden";
export interface EnrichResult {
  ok: boolean;
  code?: EnrichCode;
  message?: string;
  estimate?: { accounts: number; usd: number };
  enriched?: number;
}

export const KEY_REJECTED_MESSAGE = "Key not accepted";
export const NO_VENDORS_MESSAGE = "No data vendors are connected yet";

const vendorOf = (deps: EnrichDeps, id: string) => deps.vendors.find((v) => v.id === id && isCleared(v)) ?? null;
const keyStore = (deps: EnrichDeps, id: string) => new KeyStore({ backend: deps.keyBackend, name: `vendor:${id}` });

export async function saveVendorKey(db: Db, ctx: ActionContext, a: { vendorId: string; key: string }, deps: EnrichDeps): Promise<EnrichResult> {
  const v = vendorOf(deps, a.vendorId);
  if (!v) return { ok: false, code: "not_listed", message: "That vendor isn't available." };
  const key = (a.key ?? "").trim();
  if (key.length < 4 || key.length > 400 || /\s/.test(key)) return { ok: false, code: "invalid", message: "Paste the whole key from the vendor's site." };
  // The audit row names the vendor only; the key itself never reaches the database.
  const r = await runAction(db, ctx, {
    name: "enrich.key_saved",
    idempotencyId: `enrich.key:${ctx.ws}:${v.id}:${globalThis.crypto.randomUUID()}`,
    subject: `vendor:${v.id}`,
    run: async () => {
      await keyStore(deps, v.id).save(key);
      return null;
    },
  });
  return r.ok ? { ok: true } : { ok: false, code: r.code === "forbidden" ? "forbidden" : "failed", message: r.message };
}

export async function hasVendorKey(deps: EnrichDeps, vendorId: string): Promise<boolean> {
  return keyStore(deps, vendorId).has();
}

async function sha256Hex(s: string): Promise<string> {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const words = (s: string, n: number) => s.trim().split(/\s+/).slice(0, n).join(" ");

export async function runEnrichment(
  db: Db,
  ctx: ActionContext,
  a: { accountIds: string[]; vendorId: string; estimateSeen?: boolean; nowMs: number },
  deps: EnrichDeps,
): Promise<EnrichResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the Owner can run paid enrichment." };
  const v = vendorOf(deps, a.vendorId);
  if (!v) return { ok: false, code: "not_listed", message: NO_VENDORS_MESSAGE };
  const store = keyStore(deps, v.id);
  if (!(await store.has())) return { ok: false, code: "no_key", message: `Add your ${v.name} key first.` };
  const ids = [...new Set(a.accountIds)].slice(0, 500);
  const rows = (
    await db.query<{ id: string; domain: string }>(
      `select a.id, a.domain_norm as domain from accounts a
        where a.workspace_id = $1 and a.id = any($2::uuid[])
          and not exists (select 1 from enrichment_runs r where r.account_id = a.id and r.vendor_id = $3 and r.kind = 'company')
        order by a.id`,
      [ctx.ws, ids, v.id],
    )
  ).rows;
  if (rows.length === 0) return { ok: false, code: "already_run", message: "These accounts were already enriched. Enrichment never runs twice." };
  const usd = Math.round(rows.length * v.costPerAccountUsd * 1e6) / 1e6;
  const estimate = { accounts: rows.length, usd };
  if (!a.estimateSeen) return { ok: false, code: "needs_estimate", estimate };

  const zone = deps.zone ?? "UTC";
  const held = await reserve(db, { ws: ctx.ws, kind: "research", usd, nowMs: a.nowMs, zone });
  if (!held.ok) return { ok: false, code: "over_cap", message: held.message, estimate };

  const key = await store.get();
  const out = await enrichAccounts(v, key ?? "", rows.map((r) => r.domain));
  const found: EnrichedAccount[] = out.ok ? out.accounts : out.done;
  if (found.length === 0) {
    await release(db, held.ledgerId);
    if (!out.ok && out.reason === "key_rejected") return { ok: false, code: "key_rejected", message: KEY_REJECTED_MESSAGE };
    return { ok: false, code: "failed", message: "The vendor didn't answer. Nothing was charged to your cap." };
  }
  await settle(db, held.ledgerId, Math.round(found.length * v.costPerAccountUsd * 1e6) / 1e6);

  const byDomain = new Map(rows.map((r) => [r.domain, r.id]));
  const prepared = await Promise.all(
    found.map(async (f) => {
      const snapshot = JSON.stringify(f.fields);
      return { ...f, snapshot, hash: await sha256Hex(snapshot), accountId: byDomain.get(f.domain) as string };
    }),
  );
  const host = (u: string) => new URL(u).host.toLowerCase();
  const r = await runAction(db, ctx, {
    name: "enrich.run",
    idempotencyId: `enrich.run:${ctx.ws}:${v.id}:${prepared.map((p) => p.accountId).join(",")}`,
    subject: `vendor:${v.id}`,
    input: { accounts: prepared.length },
    run: async (tx) => {
      for (const p of prepared) {
        const url = p.sourceUrl ?? `https://${p.domain}/`;
        const src = await tx.query<{ id: string }>(
          `insert into sources (workspace_id, url, host, publisher, kind, provenance, outcome, snapshot_text, content_hash, fetched_at)
           values ($1, $2, $3, $4, 'vendor_record', $5, 'ok', $6, $7, to_timestamp($8 / 1000.0)) returning id`,
          [ctx.ws, url, host(url), v.name, `vendor:${v.id}`, p.snapshot, p.hash, a.nowMs],
        );
        for (const [k, val] of Object.entries(p.fields)) {
          const text = `${k.replace(/_/g, " ")}: ${String(val)}`;
          await tx.query(
            `insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred)
             values ($1, $2, $3, $4, $5, 'stated')`,
            [ctx.ws, p.domain, `${v.name} lists ${text}`, words(text, 14), src.rows[0].id],
          );
        }
        await tx.query("insert into enrichment_runs (workspace_id, account_id, vendor_id, kind, outcome, ran_at) values ($1, $2, $3, 'company', 'ok', to_timestamp($4 / 1000.0))", [
          ctx.ws,
          p.accountId,
          v.id,
          a.nowMs,
        ]);
      }
      return { enriched: prepared.length };
    },
  });
  if (!r.ok) return { ok: false, code: "failed", message: r.message };
  if (!out.ok && out.reason === "key_rejected") return { ok: false, code: "key_rejected", message: KEY_REJECTED_MESSAGE, enriched: prepared.length };
  return { ok: true, enriched: prepared.length, estimate };
}
