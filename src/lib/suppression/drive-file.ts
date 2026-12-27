/**
 * BP-13's add-only suppression file in Drive's appDataFolder (DB-101, D470; format shared with
 * BP-23's keep store, D561): "gtm-suppression.json" = {"v":1,"pepper":…,"entries":[{emailHash,
 * domainHash, reason, at}]}. Hashes exactly as suppression_global (the founder's pepper), never an
 * address or a name. Appending is list → get → add what is absent → update (create the first
 * time); nothing is ever removed. Every restore and every open merges the file into the database,
 * so an opt-out made after the newest backup is suppressed again (DB-37, DB-101).
 *
 * The file I/O itself lives in src/lib/rights/keep-store.ts (one writer for the file); this module
 * is the suppression side's API over it.
 */
import type { Db } from "../db/open";
import type { DriveTransport } from "../backup/drive";
import { isoAt } from "../clock";
import type { PgClient } from "../db/client";
import { emailHash, domainHash } from "./hash";
import { CANCELLED_ON_OPT_OUT } from "./suppress";
import { appendDriveSuppression, readDriveKeep, readPepper, type KeptSuppression } from "../rights/keep-store";

/** One entry of the Drive file as the suppression code reads it (hashes only). */
export interface DriveSuppressionEntry {
  email_hash: string | null;
  domain_hash: string | null;
  reason: string;
  at_ms: number;
}

const REASONS = new Set(["unsubscribe_link", "reply_opt_out", "not_interested", "wrong_person", "hard_bounce", "complaint", "dnc_manual", "import"]);
const HEX64 = /^[0-9a-f]{64}$/;

function toKept(e: DriveSuppressionEntry): KeptSuppression {
  if (!e.domain_hash || !HEX64.test(e.domain_hash)) throw new Error("A Drive suppression entry needs its domain hash.");
  if (e.email_hash != null && !HEX64.test(e.email_hash)) throw new Error("A Drive suppression entry holds hashes only.");
  return { emailHash: e.email_hash ?? null, domainHash: e.domain_hash, reason: REASONS.has(e.reason) ? e.reason : "import", at: isoAt(e.at_ms) };
}

function fromKept(k: KeptSuppression): DriveSuppressionEntry {
  const ms = Date.parse(k.at);
  return { email_hash: k.emailHash, domain_hash: k.domainHash, reason: k.reason, at_ms: Number.isFinite(ms) ? ms : 0 };
}

/** Appends one entry (add-only: an entry already there is kept as it is). Throws if Drive fails. */
export async function append(drive: DriveTransport, entry: DriveSuppressionEntry, pepper: string | null = null): Promise<void> {
  await appendDriveSuppression(drive, [toKept(entry)], pepper);
}

/** Every entry of the file (none when it does not exist yet). Throws if Drive cannot be read. */
export async function readEntries(drive: DriveTransport): Promise<DriveSuppressionEntry[]> {
  return (await readDriveKeep(drive)).suppression.map(fromKept);
}

/**
 * Merges the Drive file into the database: every entry not there yet is added (never changed or
 * removed). Idempotent: a second merge adds nothing. Throws if Drive cannot be read, so the
 * restore hold stays on (DB-101). Entries hashed with another pepper can never match this
 * database and are left in the file for the database they belong to (D561).
 */
export async function mergeOnRestore(db: Db, drive: DriveTransport): Promise<{ merged: number }> {
  const file = await readDriveKeep(drive);
  if (file.suppression.length === 0) return { merged: 0 };
  const out = await db.writeOnce(`suppression.drive_merge:${globalThis.crypto.randomUUID()}`, async (tx) => {
    const pepper = await readPepper(tx);
    let merged = 0;
    for (const s of file.suppression) {
      const made = s.pepper ?? file.pepper;
      if (made && pepper && made !== pepper) continue;
      const r = await tx.query<{ id: string }>(
        `insert into suppression_global (email_hash, domain_hash, reason, first_seen_at)
         values ($1, $2, $3, coalesce($4::timestamptz, now())) on conflict do nothing returning id`,
        [s.emailHash, s.domainHash, REASONS.has(s.reason) ? s.reason : "import", s.at || null],
      );
      merged += r.rows.length;
    }
    if (merged > 0) await cancelForSuppressedPeople(tx);
    return merged;
  });
  return { merged: out.result ?? 0 };
}

/**
 * A merged entry stops that person's unsent steps and queued sends, as suppress() does (GC-D6), so
 * the 48 h confirmation job (GC-D5) finds nothing left queued. The file holds hashes only, so the
 * people are found by hashing each known address with the founder's pepper.
 */
async function cancelForSuppressedPeople(tx: Pick<PgClient, "query">): Promise<void> {
  const people = await tx.query<{ id: string; ws: string; email: string }>(
    "select id, workspace_id as ws, lower(btrim(email)) as email from people where email is not null and btrim(email) <> ''",
  );
  for (const p of people.rows) {
    const at = p.email.lastIndexOf("@");
    if (at < 1) continue;
    const s = await tx.query<{ s: boolean }>("select is_suppressed($1, $2) as s", [await emailHash(tx, p.email), await domainHash(tx, p.email.slice(at + 1))]);
    if (s.rows[0]?.s !== true) continue;
    const st = await tx.query<{ id: string }>(
      "update sequence_steps set status = 'cancelled', cancel_reason = 'opt_out' where person_id = $1 and status = any($2::text[]) returning id",
      [p.id, [...CANCELLED_ON_OPT_OUT]],
    );
    const se = await tx.query<{ id: string }>(
      "update sends set status = 'cancelled', cancel_reason = 'opt_out' where status = 'queued' and (person_id = $1 or lower(btrim(recipient)) = $2) returning id",
      [p.id, p.email],
    );
    if (st.rows.length || se.rows.length) {
      await tx.query("select audit_append($1, 'system', null, 'suppression.merge_cancel', $2, $3::jsonb)", [
        p.ws,
        p.id,
        JSON.stringify({ cancelledSteps: st.rows.length, cancelledSends: se.rows.length }),
      ]);
    }
  }
}
