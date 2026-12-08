/**
 * The founder's connected Gmail (BP-03e; DATA_MODEL §3c mailboxes, browser-first columns).
 * Connecting is an Owner action through the one action wrapper (audit row "gmail.connect"); it
 * refuses a grant missing gmail.send or gmail.readonly (EM-26). Capture health is bookkeeping
 * written by the reply check (writeInfra: exactly-once, not a founder change, so a 60 s check
 * does not trigger a backup each minute). A revoked grant or an admin block pauses the mailbox
 * (DB-93, EM-06, EM-22, EM-23) until the founder reconnects.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { GMAIL_SCOPES, missingScopes } from "@/lib/auth/scopes";
import { GMAIL_CONNECT_MESSAGES } from "./consent";
import type { MailProvider } from "./adapter";

export type CaptureStatus = "checking" | "healthy" | "bad";
/** BP-12b: "owner" (Pause this mailbox), "health" and "kill" are the send-control pauses (migration v37 check). */
export type PausedReason = "needs_sign_in" | "admin_blocked" | "scope_missing" | "owner" | "health" | "kill" | "disconnected";

export interface MailboxRow {
  id: string;
  workspaceId: string;
  address: string;
  /** gmail (default) or outlook (BP-26, D590). */
  mailProvider: MailProvider;
  scopesGranted: string[];
  captureStatus: CaptureStatus;
  captureReason: string | null;
  lastCheckOkAtMs: number | null;
  firstFullCheckAtMs: number | null;
  lastCheckError: string | null;
  backoffUntilMs: number | null;
  backoffMs: number | null;
  pausedReason: PausedReason | null;
  watcherLastRunAtMs: number | null;
  dailyCap: number;
  connectedAtMs: number;
}

const ms = (v: unknown): number | null => (v === null || v === undefined ? null : typeof v === "string" ? Date.parse(v) : (v as { getTime(): number }).getTime());

const COLS = `id, workspace_id, address, mail_provider, scopes_granted, capture_status, capture_reason, last_check_ok_at,
  first_full_check_at, last_check_error, backoff_until, backoff_ms, paused_reason, watcher_last_run_at, daily_cap, connected_at`;

function toRow(r: Record<string, unknown>): MailboxRow {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    address: String(r.address),
    mailProvider: r.mail_provider === "outlook" ? "outlook" : "gmail",
    scopesGranted: (r.scopes_granted as string[]) ?? [],
    captureStatus: r.capture_status as CaptureStatus,
    captureReason: (r.capture_reason as string | null) ?? null,
    lastCheckOkAtMs: ms(r.last_check_ok_at),
    firstFullCheckAtMs: ms(r.first_full_check_at),
    lastCheckError: (r.last_check_error as string | null) ?? null,
    backoffUntilMs: ms(r.backoff_until),
    backoffMs: r.backoff_ms === null || r.backoff_ms === undefined ? null : Number(r.backoff_ms),
    pausedReason: (r.paused_reason as PausedReason | null) ?? null,
    watcherLastRunAtMs: ms(r.watcher_last_run_at),
    dailyCap: Number(r.daily_cap),
    connectedAtMs: ms(r.connected_at) ?? 0,
  };
}

export async function getMailbox(db: Db | PgClient, id: string): Promise<MailboxRow | null> {
  const r = await db.query<Record<string, unknown>>(`select ${COLS} from mailboxes where id = $1`, [id]);
  return r.rows.length ? toRow(r.rows[0]) : null;
}

/** v1 has one founder and one mailbox (GC-A7). `provider` limits it to one provider (BP-26). */
export async function getActiveMailbox(db: Db, provider?: MailProvider): Promise<MailboxRow | null> {
  const r = provider
    ? await db.query<Record<string, unknown>>(`select ${COLS} from mailboxes where mail_provider = $1 order by connected_at desc limit 1`, [provider])
    : await db.query<Record<string, unknown>>(`select ${COLS} from mailboxes order by connected_at desc limit 1`);
  return r.rows.length ? toRow(r.rows[0]) : null;
}

const iso = (t: number) => `to_timestamp(${Math.floor(t)}::double precision / 1000)`;

export interface ConnectInput {
  address: string;
  scopesGranted: string[];
  nowMs: number;
}

/**
 * GMAIL.connect: record the grant, start capture at "Checking…" (healthy only after the first
 * full check, F-S5-12). Reconnecting the same address clears a pause and keeps the history.
 */
export async function connectMailbox(db: Db, ctx: ActionContext, input: ConnectInput): Promise<ActionResult<{ mailboxId: string }>> {
  return runAction(db, ctx, {
    name: "gmail.connect",
    idempotencyId: `gmail.connect:${input.address.toLowerCase()}:${input.nowMs}`,
    input,
    validate: (i) => {
      const x = i as ConnectInput;
      if (!x.address || !/^[^@\s]+@[^@\s]+$/.test(x.address)) return "That isn't a Gmail address.";
      if (missingScopes(x.scopesGranted, [...GMAIL_SCOPES]).length) return GMAIL_CONNECT_MESSAGES.scopes_missing;
      return true;
    },
    run: async (tx) => {
      const address = input.address.toLowerCase();
      const existing = await tx.query<{ id: string }>("select id from mailboxes where workspace_id = $1 and lower(address) = $2", [ctx.ws, address]);
      if (existing.rows.length) {
        const id = existing.rows[0].id;
        await tx.query(
          `update mailboxes set scopes_granted = $2, paused_reason = null, capture_status = 'checking', capture_reason = null,
             backoff_until = null, backoff_ms = null, last_check_error = null where id = $1`,
          [id, input.scopesGranted],
        );
        return { mailboxId: id };
      }
      const ins = await tx.query<{ id: string }>(
        `insert into mailboxes (workspace_id, address, scopes_granted, capture_status, connected_at, created_by)
         values ($1, $2, $3, 'checking', ${iso(input.nowMs)}, $4) returning id`,
        [ctx.ws, address, input.scopesGranted, ctx.actorId ?? null],
      );
      return { mailboxId: ins.rows[0].id };
    },
    subject: input.address.toLowerCase(),
  });
}

function infraId(kind: string, mailboxId: string): string {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return `mailbox.${kind}:${mailboxId}:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Bookkeeping write on the mailbox row (health, back-off, watcher). Not a founder change. */
export async function updateMailboxHealth(
  db: Db,
  mailboxId: string,
  kind: string,
  fn: (tx: PgClient) => Promise<void>,
): Promise<void> {
  await db.writeInfra(infraId(kind, mailboxId), fn);
}

/**
 * Pause the mailbox: Google access ended (401 / invalid_grant), a Workspace admin blocks Gmail
 * (domainPolicy), or a scope is missing. Capture turns BAD; nothing sends or checks until the
 * founder reconnects. Writes a system audit row so the Activity log says what happened.
 */
export async function pauseMailbox(db: Db, mailboxId: string, reason: PausedReason): Promise<void> {
  await updateMailboxHealth(db, mailboxId, "pause", async (tx) => {
    const r = await tx.query<{ workspace_id: string; paused_reason: string | null }>(
      "select workspace_id, paused_reason from mailboxes where id = $1",
      [mailboxId],
    );
    if (!r.rows.length || r.rows[0].paused_reason === reason) return;
    await tx.query("update mailboxes set paused_reason = $2, capture_status = 'bad', capture_reason = $2 where id = $1", [mailboxId, reason]);
    await tx.query("select audit_append($1, 'system', null, 'gmail.paused', $2, $3::jsonb)", [
      r.rows[0].workspace_id,
      mailboxId,
      JSON.stringify({ reason }),
    ]);
  });
}
