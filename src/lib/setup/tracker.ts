/**
 * Setup tracker (F-S4-08): every item that has to be done before sending, each with plain words
 * and a same-origin link to the step that fixes it (SEC-12). Read only: listing never writes
 * (UI-28). TRACKER.item is navigation only (Tier 2). Tables of prompts that are not merged yet
 * are read only when they exist, so a missing table reads as "not done", never as done.
 */
import type { PgClient } from "../db/client";
import { legalIdentityStatus, LEGAL_FIX_HREF } from "../legal/identity";

export type TrackerKey =
  | "domain"
  | "authentication"
  | "reply_capture"
  | "voice"
  | "icp"
  | "region_rules"
  | "identity"
  | "claude_key"
  | "backup"
  | "warmup";

export interface TrackerItem {
  key: TrackerKey;
  label: string;
  done: boolean;
  /** Blocks sending until done (the warm-up is advice, not a blocker). */
  blocking: boolean;
  /** Same-origin in-app path to the step that fixes it. */
  fixHref: string;
}

type Reader = Pick<PgClient, "query">;

async function exists(db: Reader, table: string): Promise<boolean> {
  const r = await db.query<{ t: string | null }>("select to_regclass($1)::text as t", ["public." + table]);
  return !!r.rows[0]?.t;
}

async function truthy(db: Reader, table: string, sql: string, params: unknown[]): Promise<boolean> {
  if (!(await exists(db, table))) return false;
  const r = await db.query<{ ok: boolean }>(sql, params);
  return r.rows[0]?.ok === true;
}

export const TRACKER_HREF: Record<TrackerKey, string> = {
  domain: "/setup?step=health",
  authentication: "/setup?step=health",
  reply_capture: "/setup?step=inbox",
  voice: "/settings#voice-title",
  icp: "/setup?step=step0",
  region_rules: "/accounts?region=unknown",
  identity: LEGAL_FIX_HREF,
  claude_key: "/setup?step=claude",
  backup: "/data#backup",
  warmup: "/setup?step=health",
};

export async function readSetupTracker(db: Reader, a: { ws: string; nowMs: number; hasClaudeKey?: boolean }): Promise<TrackerItem[]> {
  const ws = a.ws;
  const mode = (await db.query<{ m: string | null }>("select send_mode as m from workspaces where id = $1", [ws])).rows[0]?.m ?? null;

  const domain = await truthy(
    db,
    "sending_domains",
    "select exists(select 1 from sending_domains where checked_at is not null and spf in ('pass','na') and dmarc in ('pass','na')) as ok",
    [],
  );
  const auth = await truthy(
    db,
    "sending_domains",
    `select exists(select 1 from sending_domains where checked_at is not null and spf in ('pass','na') and dmarc in ('pass','na')
       and (dkim = 'na' or (dkim = 'pass' and signing_confirmed_at is not null))) as ok`,
    [],
  );
  const replyCapture =
    mode === "manual" ||
    (await truthy(db, "mailboxes", "select exists(select 1 from mailboxes where workspace_id = $1 and capture_status = 'healthy') as ok", [ws]));
  const voice = await truthy(
    db,
    "voice_profiles",
    "select exists(select 1 from voice_profiles where workspace_id = $1 and jsonb_array_length(samples) > 0) as ok",
    [ws],
  );
  const icp = await truthy(db, "icp_criteria", "select exists(select 1 from icp_criteria where workspace_id = $1) as ok", [ws]);
  const regions = !(await truthy(db, "people", "select exists(select 1 from people where workspace_id = $1 and region = 'unknown') as ok", [ws]));
  const identity = (await legalIdentityStatus(db, ws)).complete;
  const backup = await truthy(db, "backups", "select exists(select 1 from backups where verified_at is not null) as ok", []);

  const item = (key: TrackerKey, label: string, done: boolean, blocking = true): TrackerItem => ({ key, label, done, blocking, fixHref: TRACKER_HREF[key] });
  return [
    item("domain", "Your sending domain is checked", domain),
    item("authentication", "SPF, DKIM and DMARC are set up for your domain", auth),
    item("reply_capture", "Replies are caught", replyCapture),
    item("voice", "Your writing voice is set", voice),
    item("icp", "Your ideal customer is described", icp),
    item("region_rules", "Every recipient's region is known", regions),
    item("identity", "Your legal details are in the footer", identity),
    item("claude_key", "Your Claude key is added", a.hasClaudeKey === true),
    item("backup", "Your backup is verified", backup),
    item("warmup", "Optional: warm up a separate sending domain over 14–28 days", false, false),
  ];
}
