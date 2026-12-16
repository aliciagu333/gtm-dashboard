// BP-25 (D582): what a new signal source does for an account. A "new signal" is a dated source with
// `sources.signal` set, published after the snooze began; it fires a signal snooze (wakeSnoozed
// returns the account once) and tells a follower. The follow notification goes through BP-23's
// notifyIn (in-app row, plus a browser row for "now"); "digest" leaves only the in-app row, which
// BP-23's digest counts. Never an email: notifyIn has no email channel (D116 as amended by D118).
import type { Db } from "../db/open";
import { followTiming, type FollowTiming } from "../accounts/follow";
import { notifyIn } from "../notify/notify";
import { readPrefs, routeFor } from "../notify/prefs";

export const FOLLOWED_SIGNAL = "followed_signal";

export async function signalArrived(
  db: Db,
  ws: string,
  input: { accountId: string; sourceId: string; nowMs: number },
): Promise<{ follow: FollowTiming | null; woke: boolean }> {
  const src = await db.query<{ ok: boolean }>(
    "select (signal is not null and published_at is not null) as ok from sources where id = $1 and workspace_id = $2",
    [input.sourceId, ws],
  );
  if (!src.rows[0]?.ok) return { follow: null, woke: false };
  const follow = await followTiming(db, input.accountId);
  if (db.readOnly) return { follow, woke: false };
  const fired = await db.writeInfra(`snooze.fire:${input.accountId}:${input.sourceId}`, (tx) => tx.query(
    `update accounts a set snooze_fired = to_timestamp($4 / 1000.0)
       from sources s
      where a.id = $1 and a.workspace_id = $2 and s.id = $3
        and a.snooze_signal and a.snooze_fired is null
        and s.published_at > coalesce(a.snoozed_at, '-infinity'::timestamptz)
      returning a.id`,
    [input.accountId, ws, input.sourceId, input.nowMs],
  ));
  if (follow !== null) await notifyFollower(db, ws, { ...input, timing: follow });
  return { follow, woke: (fired.result?.rows.length ?? 0) > 0 };
}

/**
 * One notification per followed account and source. "now" is real time unless the founder paused
 * real-time alerts (routeFor, with this account's own choice standing in for the type toggle);
 * "digest" is an in-app row only. The payload names the account, never the source text.
 */
async function notifyFollower(db: Db, ws: string, o: { accountId: string; sourceId: string; nowMs: number; timing: FollowTiming }): Promise<void> {
  const prefs = await readPrefs(db, { ws });
  const realtime = o.timing === "now" && routeFor({ ...prefs, types: { ...prefs.types, [FOLLOWED_SIGNAL]: true } }, FOLLOWED_SIGNAL, o.nowMs) === "realtime";
  const acc = await db.query<{ name: string | null; domain_norm: string }>("select name, domain_norm from accounts where id = $1 and workspace_id = $2", [o.accountId, ws]);
  const a = acc.rows[0];
  if (!a) return;
  await db.writeInfra(`follow.notify:${o.accountId}:${o.sourceId}`, (tx) =>
    notifyIn(tx, {
      ws,
      type: FOLLOWED_SIGNAL,
      realtime,
      createdAtMs: o.nowMs,
      payload: { title: `New signal at ${a.name || a.domain_norm}`, accountId: o.accountId, link: `/accounts/view?id=${o.accountId}` },
    }),
  );
}
