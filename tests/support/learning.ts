// BP-19 test helpers: events (BP-06's append-only log, LEARNING §1 fields) and a week of sending
// facts (BP-03e `sends` rows per account) for the stats, rules and lessons engines. A builder may
// widen these helpers (D145), never an assertion.
import type { Db } from "./db";
import { T0 } from "./drafting";

export const DAY = 86_400_000;

export interface EventSeed {
  type: string;
  accountId?: string | null;
  personId?: string | null;
  segmentId?: string | null;
  stage?: string;
  variantId?: string | null;
  actorKind?: "user" | "agent" | "job" | "system";
  source?: string;
  payload?: Record<string, unknown>;
  atMs?: number;
}

export async function addEvent(db: Db, ws: string, e: EventSeed) {
  await db.query(
    "insert into events (workspace_id, type, account_id, person_id, segment_id, stage, variant_id, prompt_version, config_version, actor_kind, source, payload, version, at) values ($1, $2, $3, $4, $5, $6, $7, 'p1', 1, $8, $9, $10::jsonb, 1, to_timestamp($11 / 1000.0))",
    [ws, e.type, e.accountId ?? null, e.personId ?? null, e.segmentId ?? null, e.stage ?? "seed", e.variantId ?? null, e.actorKind ?? "system", e.source ?? "app", JSON.stringify(e.payload ?? {}), e.atMs ?? T0],
  );
}

/**
 * `contacted` accounts each with one sent email (in the week before nowMs), `meetings` of them with a
 * meeting event, and `bounces` bounce events (deliverability).
 */
export async function seedWeek(db: Db, o: { contacted: number; meetings: number; bounces?: number; complaints?: number; stage?: string; nowMs?: number; segment?: string; meetingKind?: "held" | "booked" }) {
  const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  const nowMs = o.nowMs ?? T0;
  await db.query("update workspaces set current_stage = $2 where id = $1", [ws, o.stage ?? "seed"]);
  let mailbox = (await db.query<{ id: string }>("select id from mailboxes where workspace_id = $1 limit 1", [ws])).rows[0]?.id;
  if (!mailbox) mailbox = (await db.query<{ id: string }>("insert into mailboxes (workspace_id, address, capture_status) values ($1, 'founder@lane.example.com', 'healthy') returning id", [ws])).rows[0].id;
  const seg = o.segment ?? "Support teams";
  const ids: string[] = [];
  for (let i = 0; i < o.contacted; i++) {
    const acc = (await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, status) values ($1, $2, 'in_sequence') returning id", [ws, `${seg.replace(/\W/g, "").toLowerCase()}${i}.example.com`])).rows[0].id;
    ids.push(acc);
    const at = nowMs - ((i % 6) + 1) * DAY;
    await db.query(
      "insert into sends (workspace_id, mailbox_id, account_id, kind, status, send_key, message_id, recipient, sent_at) values ($1, $2, $3, 'first_touch', 'sent', $4, $5, $6, to_timestamp($7 / 1000.0))",
      [ws, mailbox, acc, `sk-${seg}-${i}`, `<m-${seg}-${i}@lane.example.com>`, `p${i}@${seg.replace(/\W/g, "").toLowerCase()}${i}.example.com`, at],
    );
    if (i < o.meetings) await addEvent(db, ws, { type: "meeting", accountId: acc, payload: { kind: o.meetingKind ?? "held" }, atMs: at + DAY / 2 });
    if (i < (o.bounces ?? 0)) await addEvent(db, ws, { type: "deliverability", accountId: acc, payload: { kind: "bounce" }, atMs: at });
    if (i < (o.complaints ?? 0)) await addEvent(db, ws, { type: "deliverability", accountId: acc, payload: { kind: "complaint" }, atMs: at });
  }
  return { ws, accountIds: ids };
}

/** A seeded pseudo-random source so allocation tests are deterministic. */
export function rng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export interface LessonSeed {
  statement?: string;
  n?: number;
  metric?: string;
  verdict?: "too_early" | "directional" | "lesson";
  isJudgment?: boolean;
  change?: Record<string, unknown>;
  status?: "proposed" | "canary" | "kept" | "undone" | "rolled_back";
  proposedAtMs?: number;
  periodStartMs?: number;
  periodEndMs?: number;
}

/**
 * A lesson row by DATA_MODEL §3e names (statement, n, period, metric, verdict, is_judgment) plus the
 * change it proposes and its state. A builder may widen the columns (D145), never an assertion.
 */
export async function seedLesson(db: Db, ws: string, o: LessonSeed = {}) {
  const start = o.periodStartMs ?? T0 - 7 * DAY;
  const end = o.periodEndMs ?? T0;
  const r = await db.query<{ id: string }>(
    "insert into lessons (workspace_id, statement, n, period_start, period_end, metric, verdict, is_judgment, change, status, proposed_at) values ($1, $2, $3, to_timestamp($4 / 1000.0), to_timestamp($5 / 1000.0), $6, $7, $8, $9::jsonb, $10, to_timestamp($11 / 1000.0)) returning id",
    [
      ws,
      o.statement ?? "Finance leads at 20-50 person companies replied more: 4 of 41 vs 1 of 39",
      o.n ?? 80,
      start,
      end,
      o.metric ?? "positive_replies_per_100",
      o.verdict ?? "directional",
      o.isJudgment ?? false,
      JSON.stringify(o.change ?? { field: "segment_share", from: { finance: 0.5, support: 0.5 }, to: { finance: 0.7, support: 0.3 } }),
      o.status ?? "canary",
      o.proposedAtMs ?? T0,
    ],
  );
  return r.rows[0].id;
}
