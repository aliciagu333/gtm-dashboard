/**
 * Does this browser's database hold anything the founder made (D273)? A new browser counts as
 * empty, and takes the newest Drive backup, until the first real answer: the pages write their own
 * bookkeeping as they open, and the first two setup screens (who approves, how data is used) are
 * shown before Google is connected, so neither may block the restore. Nor may the do-not-email list
 * this device kept through a deletion (rights/keep-store.ts merges it again after every restore).
 * Anything else does.
 */
import type { PgClient } from "../db/client";

/** Actions a founder can only take before their data is back; they answer nothing about the work. */
const BEFORE_RESTORE = ["setup.approver.choice", "setup.notice.ack"];

export async function hasFounderWork(db: Pick<PgClient, "query">): Promise<boolean> {
  const r = await db.query<{ work: boolean }>(
    `select exists (select 1 from audit_log where actor_kind = 'user' and not (action = any($1::text[])))
         or ((exists (select 1 from suppression_global) or exists (select 1 from erasure_log))
             and not exists (select 1 from idempotency_keys where id like 'keep.apply:%'))
         or exists (select 1 from accounts)
         or exists (select 1 from workspaces where current_stage is not null or product_profile is not null) as work`,
    [BEFORE_RESTORE],
  );
  return r.rows[0]?.work === true;
}
