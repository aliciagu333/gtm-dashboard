/**
 * The enrichment adapter (BP-30, D630). Only the ENRICH.run action may import it
 * (tooling/checks/enrich-import.mjs), so no job or timer can run enrichment again on its own.
 * It calls the vendor once per account and drops every field or URL that points at LinkedIn,
 * whatever the vendor sends (GC-G1).
 */
import type { EnrichVendor } from "./vendors";

const LINKEDIN = /(linkedin\.com|lnkd\.in)/i;

export interface EnrichedAccount {
  domain: string;
  fields: Record<string, string | number | boolean>;
  sourceUrl: string | null;
}
export type EnrichOutcome = { ok: true; accounts: EnrichedAccount[] } | { ok: false; reason: "key_rejected" | "failed"; done: EnrichedAccount[] };

/** Plain values only, nothing that names or links LinkedIn. */
export function cleanFields(raw: Record<string, unknown>): { fields: Record<string, string | number | boolean>; sourceUrl: string | null } {
  const fields: Record<string, string | number | boolean> = {};
  let sourceUrl: string | null = null;
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (LINKEDIN.test(k) || /linkedin/i.test(k)) continue;
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") continue;
    if (typeof v === "string" && (LINKEDIN.test(v) || v.length > 300)) continue;
    if (k === "source_url") {
      if (typeof v === "string" && /^https:\/\/[^\s/]+\//.test(v)) sourceUrl = v;
      continue;
    }
    if (!/^[a-z0-9_]{1,40}$/i.test(k)) continue;
    fields[k] = v;
  }
  return { fields, sourceUrl };
}

/** One vendor call per account, stopping at the first refused key: a wrong key is never retried. */
export async function enrichAccounts(vendor: EnrichVendor, key: string, domains: string[]): Promise<EnrichOutcome> {
  const done: EnrichedAccount[] = [];
  for (const domain of domains) {
    let r;
    try {
      r = await vendor.enrich(key, domain);
    } catch {
      return { ok: false, reason: "failed", done };
    }
    if (!r.ok) return { ok: false, reason: r.status === 401 || r.status === 403 ? "key_rejected" : "failed", done };
    done.push({ domain, ...cleanFields(r.fields) });
  }
  return { ok: true, accounts: done };
}
