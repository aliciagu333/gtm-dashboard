/**
 * Notification settings (F-S9-04, D560): one row per membership with the daily digest time, the
 * browser's IANA zone and "also email it to me". There is no all-off switch: the six real-time
 * alerts always show in the app, and everything else waits for the digest.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export interface NotifPrefs {
  digestTime: string;
  tz: string;
  alsoEmailMe: boolean;
}

export const DEFAULT_DIGEST_TIME = "08:00";
const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function isIanaZone(tz: string): boolean {
  if (typeof tz !== "string" || tz.trim() === "" || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function defaultNotifPrefs(browserTz: string): NotifPrefs {
  return { digestTime: DEFAULT_DIGEST_TIME, tz: isIanaZone(browserTz) ? browserTz : "UTC", alsoEmailMe: false };
}

async function ownerMembership(db: Pick<Db, "query">, ws: string): Promise<string | null> {
  const r = await db.query<{ id: string }>(
    "select id from memberships where workspace_id = $1 and status = 'active' order by (role = 'owner') desc, created_at limit 1",
    [ws],
  );
  return r.rows[0]?.id ?? null;
}

export async function readNotifPrefs(db: Db, ws: string): Promise<NotifPrefs | null> {
  const r = await db.query<{ digest_time: string; tz: string; also_email_me: boolean }>(
    `select p.digest_time, p.tz, p.also_email_me from notif_prefs p join memberships m on m.id = p.membership_id
      where m.workspace_id = $1 and m.status = 'active' order by (m.role = 'owner') desc, m.created_at limit 1`,
    [ws],
  );
  const x = r.rows[0];
  return x ? { digestTime: x.digest_time, tz: x.tz, alsoEmailMe: x.also_email_me } : null;
}

export async function saveNotifPrefs(
  db: Db,
  ctx: ActionContext,
  input: NotifPrefs & { idempotencyId: string },
): Promise<ActionResult<NotifPrefs>> {
  const prefs: NotifPrefs = { digestTime: input.digestTime, tz: input.tz, alsoEmailMe: input.alsoEmailMe === true };
  return runAction(db, ctx, {
    name: "notif.prefs.save",
    idempotencyId: input.idempotencyId,
    input: prefs,
    validate: (i) => {
      const p = i as NotifPrefs;
      if (!HHMM.test(p.digestTime)) return "Pick a time like 08:30.";
      if (!isIanaZone(p.tz)) return "That time zone isn't recognised.";
      return true;
    },
    run: async (tx) => {
      const membership = await ownerMembership(tx, ctx.ws);
      if (!membership) throw new Error("This workspace has no active member.");
      await tx.query(
        `insert into notif_prefs (membership_id, digest_time, tz, also_email_me) values ($1, $2, $3, $4)
         on conflict (membership_id) do update set digest_time = excluded.digest_time, tz = excluded.tz,
           also_email_me = excluded.also_email_me, updated_at = now()`,
        [membership, prefs.digestTime, prefs.tz, prefs.alsoEmailMe],
      );
      return prefs;
    },
  });
}

/** Last digest the founder has seen (epoch ms), or null. */
export async function lastDigestShown(db: Pick<Db, "query">, ws: string): Promise<number | null> {
  const r = await db.query<{ v: number | null }>(
    `select (extract(epoch from p.last_digest_due_at) * 1000)::float8 as v from notif_prefs p join memberships m on m.id = p.membership_id
      where m.workspace_id = $1 and m.status = 'active' order by (m.role = 'owner') desc, m.created_at limit 1`,
    [ws],
  );
  const v = r.rows[0]?.v;
  return v === null || v === undefined ? null : Math.round(Number(v));
}

export async function setLastDigestShown(db: Db, ws: string, dueAtMs: number): Promise<void> {
  const membership = await ownerMembership(db, ws);
  if (!membership) return;
  await db.writeInfra(`notif.digest_shown:${membership}:${dueAtMs}`, (tx) =>
    tx.query("update notif_prefs set last_digest_due_at = to_timestamp($2::double precision / 1000) where membership_id = $1", [membership, dueAtMs]),
  );
}

// --- BP-29: per-type toggles and "pause real-time, keep digest" (F-S9-04, D621) ---------------
// Keys on BP-23's notif_prefs row (`value` jsonb, no new table). A type that is on arrives in real
// time; off waits for the digest. Safety alerts are always real-time and cannot be turned off, and
// the action layer refuses a write that would turn everything off.

export const SAFETY_TYPES = ["opt_out", "send_failure", "bounce_spike", "safety_pause"] as const;
export const NOTIF_TYPES = [
  "positive_reply",
  "meeting_booked",
  "meeting_changed",
  "meeting_soon",
  ...SAFETY_TYPES,
  "research_finished",
  "approval_done",
  "weekly_lessons",
  "followed_signal",
] as const;
export type NotifType = (typeof NOTIF_TYPES)[number];

const REALTIME_DEFAULT = new Set<string>(["positive_reply", "meeting_booked", "meeting_changed", "meeting_soon", ...SAFETY_TYPES]);
export const NOTIF_DEFAULTS: Record<NotifType, boolean> = Object.fromEntries(NOTIF_TYPES.map((t) => [t, REALTIME_DEFAULT.has(t)])) as Record<NotifType, boolean>;

/** BP-23's notify() names for the same alerts (D626). */
const TYPE_ALIASES: Record<string, NotifType> = { meeting_booked_or_changed: "meeting_booked", meeting_in_2h: "meeting_soon" };

/** How long "Pause real-time, keep digest" lasts before it ends by itself. */
export const PAUSE_MS = 24 * 60 * 60 * 1000;

export interface TypePrefs {
  types: Record<NotifType, boolean>;
  pauseRealtimeUntilMs: number | null;
}

const isSafety = (t: string) => (SAFETY_TYPES as readonly string[]).includes(t);
const isType = (t: string): t is NotifType => (NOTIF_TYPES as readonly string[]).includes(t);

function cleanValue(raw: unknown): TypePrefs {
  const v = (raw && typeof raw === "object" ? raw : {}) as { types?: Record<string, unknown>; pause_until_ms?: unknown };
  const types = { ...NOTIF_DEFAULTS };
  for (const [k, on] of Object.entries(v.types ?? {})) if (isType(k) && typeof on === "boolean") types[k] = on;
  for (const t of SAFETY_TYPES) types[t] = true;
  const until = typeof v.pause_until_ms === "number" && Number.isFinite(v.pause_until_ms) ? v.pause_until_ms : null;
  return { types, pauseRealtimeUntilMs: until };
}

export async function readPrefs(db: Pick<Db, "query">, a: { ws: string }): Promise<TypePrefs> {
  const r = await db.query<{ value: unknown }>(
    `select p.value from notif_prefs p join memberships m on m.id = p.membership_id
      where m.workspace_id = $1 and m.status = 'active' order by (m.role = 'owner') desc, m.created_at limit 1`,
    [a.ws],
  );
  return cleanValue(r.rows[0]?.value);
}

/** Real-time or digest for one alert type, given the founder's toggles and any pause. */
export function routeFor(prefs: TypePrefs, type: string, nowMs: number): "realtime" | "digest" {
  const t = TYPE_ALIASES[type] ?? type;
  if (isSafety(t)) return "realtime";
  if (prefs.pauseRealtimeUntilMs !== null && nowMs < prefs.pauseRealtimeUntilMs) return "digest";
  return isType(t) && prefs.types[t] ? "realtime" : "digest";
}

export const SAFETY_LOCKED_MESSAGE = "Safety alerts (opt-outs, failed sends, bounce warnings, safety pauses) always arrive right away.";

export async function savePrefs(
  db: Db,
  ctx: ActionContext,
  input: { types?: Partial<Record<string, boolean>>; pauseRealtime?: boolean; nowMs: number },
): Promise<ActionResult<TypePrefs>> {
  const current = await readPrefs(db, { ws: ctx.ws });
  const types = { ...current.types };
  for (const [k, on] of Object.entries(input.types ?? {})) {
    if (typeof on !== "boolean") continue;
    if (!isType(k)) return { ok: false, code: "invalid", message: "That notification type isn't recognised." };
    if (isSafety(k) && on === false) return { ok: false, code: "invalid", message: SAFETY_LOCKED_MESSAGE };
    types[k] = on;
  }
  if (NOTIF_TYPES.every((t) => !types[t])) return { ok: false, code: "invalid", message: "Keep at least one alert on." };
  const pause =
    input.pauseRealtime === true ? input.nowMs + PAUSE_MS : input.pauseRealtime === false ? null : current.pauseRealtimeUntilMs;
  const next: TypePrefs = { types, pauseRealtimeUntilMs: pause };
  return runAction(db, ctx, {
    name: "notif.toggle",
    idempotencyId: `notif.toggle:${ctx.ws}:${input.nowMs}:${JSON.stringify(next)}`,
    input: next,
    run: async (tx) => {
      const membership = await ownerMembership(tx, ctx.ws);
      if (!membership) throw new Error("This workspace has no active member.");
      const value = JSON.stringify({ types: next.types, pause_until_ms: next.pauseRealtimeUntilMs });
      await tx.query(
        `insert into notif_prefs (membership_id, tz, value) values ($1, 'UTC', $2::jsonb)
         on conflict (membership_id) do update set value = excluded.value, updated_at = now()`,
        [membership, value],
      );
      return next;
    },
  });
}
