// BP-25 (D582): what a new signal source does for an account. A "new signal" is a dated source with
// `sources.signal` set, published after the snooze began; it fires a signal snooze (wakeSnoozed
// returns the account once) and tells a follower. The follow notification itself goes through
// BP-09/BP-23's founder notifier once those merge (D586); until then the result names the timing.
import type { Db } from "../db/open";
import { followTiming, type FollowTiming } from "../accounts/follow";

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
  if (db.readOnly) return { follow: await followTiming(db, input.accountId), woke: false };
  const fired = await db.writeInfra(`snooze.fire:${input.accountId}:${input.sourceId}`, (tx) => tx.query(
    `update accounts a set snooze_fired = to_timestamp($4 / 1000.0)
       from sources s
      where a.id = $1 and a.workspace_id = $2 and s.id = $3
        and a.snooze_signal and a.snooze_fired is null
        and s.published_at > coalesce(a.snoozed_at, '-infinity'::timestamptz)
      returning a.id`,
    [input.accountId, ws, input.sourceId, input.nowMs],
  ));
  return { follow: await followTiming(db, input.accountId), woke: (fired.result?.rows.length ?? 0) > 0 };
}
