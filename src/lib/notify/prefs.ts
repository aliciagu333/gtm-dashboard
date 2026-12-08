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
