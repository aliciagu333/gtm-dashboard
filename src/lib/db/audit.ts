/**
 * The append-only, hash-chained audit log (DATA_MODEL §7, GC-I1). Every append goes
 * through the SECURITY DEFINER `audit_append` SQL function, which serialises a workspace's
 * chain with an advisory lock so it can never fork (DB-40, SEC-36). `verifyAuditChain`
 * recomputes the chain and checks the head pointer.
 */
import type { PgClient } from "./client";

export interface AuditEntry {
  ws: string;
  actorKind: string;
  actorId?: string | null;
  action: string;
  subject?: string | null;
  detail?: Record<string, unknown> | null;
}

export interface AuditAppendResult {
  seq: number;
  rowHash: string;
}

export async function auditAppend(client: PgClient, entry: AuditEntry): Promise<AuditAppendResult> {
  const r = await client.query<{ seq: number | string; row_hash: string }>(
    "select seq, row_hash from audit_append($1, $2, $3, $4, $5, $6::jsonb)",
    [
      entry.ws,
      entry.actorKind,
      entry.actorId ?? null,
      entry.action,
      entry.subject ?? null,
      JSON.stringify(entry.detail ?? {}),
    ],
  );
  return { seq: Number(r.rows[0].seq), rowHash: r.rows[0].row_hash };
}

export interface ChainResult {
  valid: boolean;
  contiguous: boolean;
  count: number;
}

export async function verifyAuditChain(client: PgClient, ws: string): Promise<ChainResult> {
  const v = await client.query<{ valid: boolean }>("select verify_chain($1) as valid", [ws]);
  const c = await client.query<{ n: number | string; mn: number | string | null; mx: number | string | null }>(
    "select count(*)::int as n, min(seq)::int as mn, max(seq)::int as mx from audit_log where ws = $1",
    [ws],
  );
  const n = Number(c.rows[0].n);
  const mn = c.rows[0].mn === null ? 0 : Number(c.rows[0].mn);
  const mx = c.rows[0].mx === null ? 0 : Number(c.rows[0].mx);
  const contiguous = n === 0 ? true : mn === 1 && mx === n;
  return { valid: Boolean(v.rows[0].valid), contiguous, count: n };
}
