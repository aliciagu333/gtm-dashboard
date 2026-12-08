/**
 * The post-restore hold (BP-13, DB-101, D470; contract src/lib/contracts/restore-hold.ts, D483).
 * Every restore, automatic or chosen, calls onRestored first: it writes settings_local
 * 'restore_hold' = { backupAtMs }, and the send gate (src/lib/send/gate.ts, check 'restore_hold')
 * refuses while that row exists. finishRestoreCatchUp clears it only when both have finished:
 *   1. the add-only Drive suppression file is merged into the database, and
 *   2. a Gmail SEARCH for messages since the backup's time (never history ids, which may have
 *      expired) has run, and every opt-out or "not interested" in it is suppressed again.
 * Any failure (Gmail or Drive unreachable, a write refused) leaves the hold on; nothing throws.
 * Found replies are untrusted text: only the code keyword net reads them (GC-D1, EM-45).
 */
import type { Db } from "../db/open";
import type { DriveTransport } from "../backup/drive";
import type { SearchReplies } from "../contracts/restore-hold";
import type { SuppressionReason } from "../contracts/suppression";
import { optOutNet } from "../optout/net";
import { suppressIn } from "./suppress";
import { mergeOnRestore } from "./drive-file";

export const RESTORE_HOLD_KEY = "restore_hold";
export const RESTORE_HOLD_MESSAGE = "Checking for replies since your backup — sending resumes when done";

interface HoldValue {
  backupAtMs: number;
}

async function readHold(db: Db): Promise<{ raw: string; value: HoldValue } | null> {
  const r = await db.query<{ v: HoldValue | null; raw: string }>("select value as v, value::text as raw from settings_local where name = $1", [RESTORE_HOLD_KEY]);
  const row = r.rows[0];
  if (!row) return null;
  const ms = Number(row.v?.backupAtMs);
  // A hold whose time cannot be read searches from the very start: never less than asked.
  return { raw: row.raw, value: { backupAtMs: Number.isFinite(ms) ? ms : 0 } };
}

/** Sets the hold for a restore of a backup taken at backupAtMs (called before anything else is written). */
export async function onRestored(db: Db, o: { backupAtMs: number }): Promise<void> {
  const at = Number.isFinite(o.backupAtMs) ? o.backupAtMs : 0;
  await db.writeOnce(`restore_hold.set:${globalThis.crypto.randomUUID()}`, async (tx) => {
    // Two restores before a catch-up: keep the older backup time, so the search covers both gaps.
    await tx.query(
      `insert into settings_local (name, value) values ($1, $2::jsonb)
       on conflict (name) do update set value = case
         when (settings_local.value ->> 'backupAtMs') ~ '^[0-9]+(\\.[0-9]+)?$'
              and (settings_local.value ->> 'backupAtMs')::double precision <= (excluded.value ->> 'backupAtMs')::double precision
         then settings_local.value else excluded.value end`,
      [RESTORE_HOLD_KEY, JSON.stringify({ backupAtMs: at })],
    );
  });
}

export async function restoreHoldActive(db: Db): Promise<boolean> {
  return (await readHold(db)) !== null;
}

function reasonFor(subject: string, text: string): SuppressionReason | null {
  const net = optOutNet(text);
  if (net.optOut) return "reply_opt_out";
  if (/^\s*(re:\s*)?unsubscribe\b/i.test(subject)) return "unsubscribe_link";
  if (net.notInterested) return "not_interested"; // handled exactly like an opt-out (GC-D2)
  return null;
}

export interface CatchUpResult {
  reapplied: number;
  merged: number;
  cleared: boolean;
}

/**
 * The post-restore catch-up: Drive merge, then the Gmail search since the backup's time with
 * every opt-out in it re-applied, then the hold is cleared. Never throws.
 */
export async function finishRestoreCatchUp(
  db: Db,
  ws: string,
  o: { searchReplies: SearchReplies; drive: DriveTransport | null; nowMs: number },
): Promise<CatchUpResult> {
  const hold = await readHold(db);
  if (!hold) return { reapplied: 0, merged: 0, cleared: true };

  let merged = 0;
  let mergedOk = false;
  if (o.drive) {
    try {
      merged = (await mergeOnRestore(db, o.drive)).merged;
      mergedOk = true;
    } catch {
      // Drive unreadable: the hold stays on and the next attempt merges again.
    }
  }

  let reapplied = 0;
  let searchedOk = false;
  try {
    const found = await o.searchReplies({ afterMs: hold.value.backupAtMs });
    const me = await db.query<{ a: string }>("select lower(value #>> '{}') as a from settings_local where name = 'founder_email' and jsonb_typeof(value) = 'string'");
    const own = new Set(me.rows.map((r) => r.a));
    for (const m of found) {
      const email = (m.personEmail ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email) || own.has(email)) continue;
      const reason = reasonFor(m.subject ?? "", m.text ?? "");
      if (!reason) continue;
      await db.writeOnce(`restore_hold.reapply:${globalThis.crypto.randomUUID()}`, (tx) =>
        suppressIn(tx, ws, { email }, reason, { restoreCatchUp: true }),
      );
      reapplied++;
    }
    searchedOk = true;
  } catch {
    // Gmail search failed or a write was refused: the hold stays on.
  }

  if (!mergedOk || !searchedOk) return { reapplied, merged, cleared: false };
  try {
    await db.writeOnce(`restore_hold.clear:${globalThis.crypto.randomUUID()}`, async (tx) => {
      // Only the hold this catch-up covered: a newer restore's hold set meanwhile stays. The
      // settings_local audit trigger records the delete; setting the hold adds only its own row
      // (the restored database otherwise matches the backup, D482).
      await tx.query("delete from settings_local where name = $1 and value::text = $2", [RESTORE_HOLD_KEY, hold.raw]);
    });
  } catch {
    return { reapplied, merged, cleared: false };
  }
  return { reapplied, merged, cleared: !(await restoreHoldActive(db)) };
}

/** The contract shape (RestoreHold) the app's launch calls, with the Drive file bound in. */
export function restoreHold(drive: DriveTransport | null) {
  return {
    onRestored,
    active: restoreHoldActive,
    catchUp: (db: Db, ws: string, o: { searchReplies: SearchReplies; nowMs: number }) => finishRestoreCatchUp(db, ws, { ...o, drive }),
  };
}
