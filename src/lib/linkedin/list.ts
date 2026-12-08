// BP-14 "LinkedIn to send" (SCREENS_SPEC §3b) and its Needs-you cell (§1). Reads the browser
// database only (no network, AI-44). Every item carries its canCopy verdict (GC-J2): a blocked
// item stays on the list with its reason and no Copy button; a suppressed person's item is not
// listed at all ("their LinkedIn item disappears").
import { createSuppressionChecker } from "../suppression/check";
import { canCopy, type CopyState, type CopyVerdict } from "./can-copy";
import { copyButtonLabel } from "./copy-open";
import { profileUrlFor } from "./profile-url";
import { DEFAULT_DAILY_CAP } from "./assist";

type Q = { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };

export const LI_CHANNELS = ["linkedin_message", "linkedin_connect_note", "linkedin_manual"] as const;
/** LinkedIn path (DATA_MODEL §4): approved → to_paste → pasted → marked_sent (human only). */
export const LISTED_STATUSES = ["approved", "to_paste", "pasted"] as const;
/** Account statuses that may still get a LinkedIn touch. */
const LIVE_ACCOUNT = ["approved", "in_sequence"];

export interface LinkedInItem {
  stepId: string;
  accountId: string;
  personId: string | null;
  personName: string;
  personTitle: string | null;
  company: string;
  channel: string;
  status: string;
  message: string;
  profileUrl: string | null;
  buttonLabel: string;
  verdict: CopyVerdict;
}

interface StepRow {
  step_id: string;
  status: string;
  channel: string;
  account_id: string;
  account_status: string;
  domain: string;
  person_id: string | null;
  name: string | null;
  title: string | null;
  email: string | null;
  linkedin_url: string | null;
  linkedin_url_origin: string | null;
  body: string | null;
}

/** True once BP-07's sequence tables exist (before that there are no LinkedIn steps to list). */
export async function linkedinTablesReady(db: Q): Promise<boolean> {
  const r = await db.query<{ ok: boolean }>(
    "select (to_regclass('sequence_steps') is not null and to_regclass('sequences') is not null and to_regclass('message_bodies') is not null) as ok",
  );
  return r.rows[0]?.ok === true;
}

/** Workspace-level stops. Pause and kill switch are BP-12a's columns (D450); read through jsonb so
 * this works before they exist (no column = no pause yet). */
export async function workspaceStops(db: Q, ws: string): Promise<{ killSwitch: boolean; paused: boolean; ownerAway: boolean }> {
  const r = await db.query<{ j: Record<string, unknown> | null }>("select to_jsonb(w) as j from workspaces w where id = $1", [ws]);
  const j = r.rows[0]?.j ?? {};
  const pausedAt = j.paused_at ?? null;
  const reason = typeof j.paused_reason === "string" ? j.paused_reason : null;
  const killSwitch = pausedAt !== null && reason === "kill";
  const paused = pausedAt !== null && !killSwitch;
  return { killSwitch, paused, ownerAway: false };
}

/** Accounts with an open reply check: a captured reply not yet handled (BP-15 triages it). */
async function accountsWithOpenReply(db: Q, ws: string): Promise<Set<string>> {
  const r = await db.query<{ account_id: string }>(
    `select distinct coalesce(r.account_id, p.account_id) as account_id
       from replies r left join people p on p.id = r.person_id
      where r.workspace_id = $1 and not r.is_auto_reply and r.status in ('captured','needs_owner')
        and coalesce(r.account_id, p.account_id) is not null`,
    [ws],
  );
  return new Set(r.rows.map((x) => x.account_id));
}

async function stepRows(db: Q, ws: string, where: string, params: unknown[]): Promise<StepRow[]> {
  const r = await db.query<StepRow>(
    `select st.id as step_id, st.status, st.channel, a.id as account_id, a.status as account_status, a.domain_norm as domain,
            p.id as person_id, p.name, p.title, p.email, p.linkedin_url, p.linkedin_url_origin,
            (select mb.body from message_bodies mb where mb.step_id = st.id order by mb.version desc, mb.created_at desc, mb.id desc limit 1) as body
       from sequence_steps st
       join sequences q on q.id = st.sequence_id
       join accounts a on a.id = q.account_id
       left join people p on p.id = st.person_id
      where st.workspace_id = $1 and st.channel = any($2::text[]) and ${where}
      order by st.scheduled_for nulls first, a.domain_norm, st.step_no`,
    [ws, LI_CHANNELS, ...params],
  );
  return r.rows;
}

async function toItems(db: Q, ws: string, rows: StepRow[]): Promise<LinkedInItem[]> {
  const stops = await workspaceStops(db, ws);
  const openReply = await accountsWithOpenReply(db, ws);
  const checker = createSuppressionChecker(db);
  const out: LinkedInItem[] = [];
  for (const row of rows) {
    const target = row.email ? { email: row.email } : { domain: row.domain };
    const suppressed = await checker.isSuppressed(ws, target);
    const state: CopyState = {
      ...stops,
      suppressed,
      accountStopped: !LIVE_ACCOUNT.includes(row.account_status),
      openReplyCheck: openReply.has(row.account_id),
    };
    const profileUrl = profileUrlFor({ linkedinUrl: row.linkedin_url, origin: row.linkedin_url_origin });
    out.push({
      stepId: row.step_id,
      accountId: row.account_id,
      personId: row.person_id,
      personName: row.name ?? "Unknown person",
      personTitle: row.title,
      company: row.domain,
      channel: row.channel,
      status: row.status,
      message: row.body ?? "",
      profileUrl,
      buttonLabel: copyButtonLabel(profileUrl),
      verdict: row.body ? canCopy(state) : { ok: false, reason: "account_stopped", message: "This step has no approved message yet." },
    });
  }
  return out;
}

/** Due LinkedIn steps waiting for the founder: approved, to_paste or pasted, never email steps,
 * future steps or marked_sent; a suppressed person's steps are left out. */
export async function linkedinToSend(db: Q, ws: string, opts: { nowMs: number }): Promise<LinkedInItem[]> {
  const rows = await stepRows(db, ws, "st.status = any($3::text[]) and (st.scheduled_for is null or st.scheduled_for <= to_timestamp($4 / 1000.0))", [
    LISTED_STATUSES,
    opts.nowMs,
  ]);
  const items = await toItems(db, ws, rows);
  return items.filter((i) => i.verdict.ok || i.verdict.reason !== "suppressed");
}

/** One step's current item (for the on-click re-check), whatever its status. */
export async function linkedinItem(db: Q, ws: string, stepId: string): Promise<LinkedInItem | null> {
  const rows = await stepRows(db, ws, "st.id = $3", [stepId]);
  return (await toItems(db, ws, rows))[0] ?? null;
}

const DAY_MS = 86_400_000;

/** Assisted pastes logged in the day starting at dayStartMs (copy-and-open never counts). */
export async function pasteCountToday(db: Q, ws: string, dayStartMs: number): Promise<number> {
  const r = await db.query<{ n: number }>(
    "select count(*)::int as n from linkedin_actions where workspace_id = $1 and action = 'pasted' and created_at >= to_timestamp($2 / 1000.0) and created_at < to_timestamp($3 / 1000.0)",
    [ws, dayStartMs, dayStartMs + DAY_MS],
  );
  return Number(r.rows[0]?.n ?? 0);
}

/** UTC day start of an instant (the paste cap's day). */
export function dayStartOf(ms: number): number {
  return ms - (((ms % DAY_MS) + DAY_MS) % DAY_MS);
}

export interface LinkedInSettings {
  settingsId: string | null;
  noticeAcceptedAt: string | null;
  noticeVersion: string | null;
  cap: number;
}

/** The workspace Owner's user_settings (v1: one founder per workspace, D118, D174). */
export async function linkedinSettings(db: Q, ws: string): Promise<LinkedInSettings> {
  const r = await db.query<{ id: string; at: string | null; v: string | null; cap: number }>(
    `select to_jsonb(us)->>'id' as id, (to_jsonb(us)->>'li_notice_accepted_at') as at, (to_jsonb(us)->>'li_notice_version') as v, us.li_daily_cap as cap
       from user_settings us join memberships m on m.id = us.membership_id
      where m.workspace_id = $1 and m.role = 'owner' and m.status = 'active'
      order by us.created_at limit 1`,
    [ws],
  );
  const row = r.rows[0];
  if (!row) return { settingsId: null, noticeAcceptedAt: null, noticeVersion: null, cap: DEFAULT_DAILY_CAP };
  return { settingsId: row.id, noticeAcceptedAt: row.at, noticeVersion: row.v, cap: Number(row.cap) };
}

export interface NeedsYouCell {
  label: "LinkedIn to send";
  count: number;
  status: "You press Send";
  action: "Open list";
  pastesToday: number;
  cap: number;
}

export async function needsYouCell(db: Q, ws: string, opts: { nowMs: number; dayStartMs?: number }): Promise<NeedsYouCell> {
  const items = await linkedinToSend(db, ws, { nowMs: opts.nowMs });
  const settings = await linkedinSettings(db, ws);
  const pastesToday = await pasteCountToday(db, ws, opts.dayStartMs ?? dayStartOf(opts.nowMs));
  return { label: "LinkedIn to send", count: items.length, status: "You press Send", action: "Open list", pastesToday, cap: settings.cap };
}
