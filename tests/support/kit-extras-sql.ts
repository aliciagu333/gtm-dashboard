// BP-27 test seeds in plain SQL (tests-ahead draft). No src imports except the Db type, so the
// database rung (tests/db, run by tsx with no "@/" alias) can load this file and fail only on the
// missing tables. Column names follow DATA_MODEL §3b/§3d and the earlier tests-ahead branches
// (bp-06 accounts/sources/claims, bp-17 meetings/meeting_kits/meeting_outcomes/deals). A builder
// adapts these seeds to the real schema (D145); never an assertion.
//
// Schema this file assumes beyond DATA_MODEL (listed in docs/build-log/BP-27.md):
//   deals.closed_at (the decision time; BP-18's close writes it) — win/loss due_at = closed_at + 30 days
//   meeting_kits.stage holds the nine MEETING_KIT_SPEC keys (D601); meeting_kits.content jsonb
//   meeting_outcomes.prefill jsonb carries `objections: string[]` (BP-17 prefill shape)
import type { Db } from "./db";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** A realistic fixed instant (BUILD_LESSONS: no Date.now(); fake clocks must not start in 1970). */
export const T0 = Date.parse("2026-12-07T09:00:00Z");
const FMT = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
/** ISO-8601 UTC for a fixed instant (no Date constructor outside src/lib/clock, CC-25). */
export function iso(ms: number): string {
  const p = Object.fromEntries(FMT.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`;
}
let seq = 0;

/** The nine MEETING_KIT_SPEC kit keys, in order (D601). Fixed by the spec, not by the code. */
export const KIT_KEYS = [
  "discovery",
  "demo",
  "technical_security",
  "pilot",
  "proposal",
  "negotiation",
  "procurement_legal",
  "close",
  "handoff",
] as const;
export type KitKey = (typeof KIT_KEYS)[number];
/** MEETING_KIT_SPEC stages 3–9: the later-stage kits this prompt adds. */
export const LATER_KITS: readonly KitKey[] = KIT_KEYS.slice(2);
/** DATA_MODEL §2 deal_stage (the six board values, D601). */
export const DEAL_STAGES = ["discovery", "qualified", "evaluation", "proposal", "won", "lost"] as const;

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).rows[0].n);
}

export async function setCompanyStage(db: Db, ws: string, stage: "pre_seed" | "seed" | "series_a_plus"): Promise<void> {
  await db.query("update workspaces set current_stage = $2 where id = $1", [ws, stage]);
}

/**
 * Archetype E "enterprise / regulated seller" (PERSONAS "Who they sell to: enterprise & regulated",
 * D605): product_profile.customer_segment = 'enterprise', or workspaces.regulated = true.
 */
export async function setSeller(db: Db, ws: string, kind: "enterprise" | "regulated" | "smb"): Promise<void> {
  const segment = kind === "enterprise" ? "enterprise" : "smb";
  await db.query(
    `update workspaces set regulated = $3,
       product_profile = jsonb_set(coalesce(product_profile, '{"offering_kind": "product"}'::jsonb), '{customer_segment}', to_jsonb($2::text))
     where id = $1`,
    [ws, segment, kind === "regulated"],
  );
}

export async function seedAccount(db: Db, ws: string, domain: string, status = "meeting"): Promise<string> {
  const r = await db.query<{ id: string }>(
    "insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id",
    [ws, domain, domain.split(".")[0]],
  );
  if (status !== "universe") await setAccountStatus(db, r.rows[0].id, status);
  return r.rows[0].id;
}

/**
 * State setup only (as tests/support/accounts.ts and booking-seed.ts): a new account starts in
 * `universe` and the state machine guards each move, so the fixture writes the status with
 * triggers off. Never product code (D606).
 */
export async function setAccountStatus(db: Db, accountId: string, status: string): Promise<void> {
  await db.raw.query("set session_replication_role = replica");
  try {
    await db.raw.query("update accounts set status = $2 where id = $1", [accountId, status]);
  } finally {
    await db.raw.query("set session_replication_role = default");
  }
}

/** One typed, already-quarantined fact (a source + an evidence claim) about `domain`. */
export async function seedClaim(db: Db, ws: string, o: { domain: string; text: string; url?: string; quote?: string }): Promise<{ claimId: string; sourceId: string; url: string }> {
  const url = o.url ?? `https://${o.domain}/news/${Math.abs(hash(o.text))}`;
  const src = await db.query<{ id: string }>(
    `insert into sources (workspace_id, url, host, provenance, outcome, snapshot_text, content_hash, fetched_at, published_at, kind)
     values ($1, $2, $3, 'search', 'ok', $4, $5, $6, $6, 'web_page') returning id`,
    [ws, url, new URL(url).hostname, `${o.text}. Stated in public.`, `h${Math.abs(hash(url))}`, iso(T0 - 5 * DAY)],
  );
  // A verified excerpt carries its offsets and check time (BP-03b, GC-F4; D606).
  const quote = o.quote ?? o.text.split(/\s+/).slice(0, 10).join(" ");
  const at = `${o.text}. Stated in public.`.indexOf(quote);
  const claim = await db.query<{ id: string }>(
    `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, source_id, stated_or_inferred, excerpt_found, quote_start, quote_end, checked_at)
     values ($1, $2, 'news', $3, $4, $5, 'stated', $6, $7, $8, $9) returning id`,
    [ws, o.domain, o.text, quote, src.rows[0].id, at >= 0, at >= 0 ? at : null, at >= 0 ? at + quote.length : null, iso(T0 - 5 * DAY)],
  );
  return { claimId: claim.rows[0].id, sourceId: src.rows[0].id, url };
}

/** Untrusted text that must never reach Ask the kit (AI-73): a raw reply body on the account. */
export async function seedRawReply(db: Db, ws: string, accountId: string, text: string): Promise<void> {
  // BP-03e's reply columns (D606): a captured Gmail reply and its stored body.
  const r = await db.query<{ id: string }>(
    `insert into replies (workspace_id, account_id, gmail_message_id, thread_id, from_address, received_at, intent, status)
     values ($1, $2, $3, $3, 'cfo@brightwell.example.com', $4, 'question_objection', 'needs_owner') returning id`,
    [ws, accountId, `gm-${++seq}`, iso(T0 - DAY)],
  );
  await db.query("insert into reply_bodies (workspace_id, reply_id, body_text) values ($1, $2, $3)", [ws, r.rows[0].id, text]);
}

export async function seedMeeting(db: Db, ws: string, accountId: string, o: { startsAtMs?: number; status?: string; ext?: string } = {}): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into meetings (workspace_id, account_id, starts_at, booking_source, external_id, status)
     values ($1, $2, $3, 'manual', $4, $5) returning id`,
    [ws, accountId, iso(o.startsAtMs ?? T0 + DAY), o.ext ?? `m-${accountId}-${++seq}`, o.status ?? "booked"],
  );
  return r.rows[0].id;
}

export async function seedKitRow(db: Db, ws: string, meetingId: string, stage: KitKey, content: unknown = {}): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into meeting_kits (workspace_id, meeting_id, stage, kit_version, content)
     values ($1, $2, $3, (select coalesce(max(kit_version), 0) + 1 from meeting_kits where meeting_id = $2), $4::jsonb) returning id`,
    [ws, meetingId, stage, JSON.stringify(content)],
  );
  return r.rows[0].id;
}

/** A held meeting whose outcome the founder confirmed (BP-17), with the objections it captured. */
export async function seedConfirmedOutcome(
  db: Db,
  ws: string,
  meetingId: string,
  o: { objections?: string[]; confirmed?: boolean; atMs?: number } = {},
): Promise<string> {
  await db.query("update meetings set status = 'held' where id = $1", [meetingId]);
  const r = await db.query<{ id: string }>(
    `insert into meeting_outcomes (workspace_id, meeting_id, confirmed, prefill, edit_history, next_step, next_step_date, updated_at)
     values ($1, $2, $3, $4::jsonb, '[]'::jsonb, 'Next working session', $5, $6) returning id`,
    [ws, meetingId, o.confirmed ?? true, JSON.stringify({ objections: o.objections ?? [] }), iso((o.atMs ?? T0) + 7 * DAY).slice(0, 10), iso(o.atMs ?? T0)],
  );
  return r.rows[0].id;
}

export async function seedDeal(db: Db, ws: string, accountId: string, o: { stage?: string; closedAtMs?: number | null; lostReason?: string | null } = {}): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into deals (workspace_id, account_id, stage, amount_est, close_date, close_date_changes, lost_reason, closed_at, close_reason)
     values ($1, $2, $3, 12000, $4, 0, $5, $6, case when $3 in ('won','lost') then coalesce($5, 'champion') end) returning id`,
    [ws, accountId, o.stage ?? "qualified", iso(T0 + 60 * DAY).slice(0, 10), o.lostReason ?? null, o.closedAtMs ? iso(o.closedAtMs) : null],
  );
  return r.rows[0].id;
}

/**
 * A decided deal (won or lost at `decidedAtMs`) whose meetings went through `path` in order, each
 * with a kit at that stage and (unless `unconfirmed`) a confirmed outcome.
 */
export async function seedDecidedDeal(
  db: Db,
  ws: string,
  o: { domain: string; path: readonly KitKey[]; decidedAtMs: number; result?: "won" | "lost"; unconfirmed?: boolean; objections?: string[] },
): Promise<{ accountId: string; dealId: string; meetingIds: string[] }> {
  const accountId = await seedAccount(db, ws, o.domain, "opportunity");
  const meetingIds: string[] = [];
  const start = o.decidedAtMs - (o.path.length + 1) * 7 * DAY;
  for (const [i, stage] of o.path.entries()) {
    const at = start + i * 7 * DAY;
    const m = await seedMeeting(db, ws, accountId, { startsAtMs: at, ext: `${o.domain}-${i}` });
    await seedKitRow(db, ws, m, stage);
    await seedConfirmedOutcome(db, ws, m, { confirmed: !o.unconfirmed, atMs: at + HOUR, objections: o.objections });
    meetingIds.push(m);
  }
  const result = o.result ?? "won";
  const dealId = await seedDeal(db, ws, accountId, { stage: result, closedAtMs: o.decidedAtMs, lostReason: result === "lost" ? "no_budget" : null });
  await setAccountStatus(db, accountId, result);
  return { accountId, dealId, meetingIds };
}

/** A deal with no confirmed meeting for `idleDays` (for the slip-flag recompute). */
export async function seedOpenDeal(db: Db, ws: string, o: { domain: string; lastMeetingDaysAgo: number; nowMs: number; closeDateChanges?: number }): Promise<string> {
  const accountId = await seedAccount(db, ws, o.domain, "opportunity");
  const m = await seedMeeting(db, ws, accountId, { startsAtMs: o.nowMs - o.lastMeetingDaysAgo * DAY, ext: `${o.domain}-last` });
  await seedKitRow(db, ws, m, "demo");
  await seedConfirmedOutcome(db, ws, m, { atMs: o.nowMs - o.lastMeetingDaysAgo * DAY + HOUR });
  // A dated next step in the future, so only the no-meeting and close-date reasons can fire.
  await db.query("update meeting_outcomes set next_step_date = $2 where meeting_id = $1", [m, iso(o.nowMs + 3 * DAY).slice(0, 10)]);
  const dealId = await seedDeal(db, ws, accountId, { stage: "evaluation" });
  if (o.closeDateChanges) await db.query("update deals set close_date_changes = $2 where id = $1", [dealId, o.closeDateChanges]);
  return dealId;
}

/** Spend today's whole daily cost cap (BP-03d cost_ledger), so every new run is refused. */
export async function spendWholeCap(db: Db, ws: string, nowMs = T0): Promise<void> {
  await db.query("update workspaces set cost_cap_usd = 1 where id = $1", [ws]);
  // BP-03d's ledger columns: one settled row for the whole cap on that (UTC) day.
  await db.query(
    "insert into cost_ledger (workspace_id, day, job_kind, status, reserved_usd, settled_usd, price_version) values ($1, $2, 'research', 'settled', 1, 1, 'test')",
    [ws, iso(nowMs).slice(0, 10)],
  );
}

/** A whole-table fingerprint, to prove an action changed nothing in it. */
export async function tableDump(db: Db, table: string): Promise<string> {
  return JSON.stringify((await db.query(`select * from ${table} order by id`)).rows);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
