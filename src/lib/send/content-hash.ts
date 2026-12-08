/**
 * The send path's view of an approval's content hash (BP-12a, UI-10). It is BP-09's approval
 * hash (src/lib/approval/hash.ts), the one written on every approval, so the gate's "covers the
 * current content" compares like with like (D464: an earlier second hash here made every
 * approved sequence fail the approval check once BP-09's real reader was wired).
 */
import type { PgClient } from "../db/client";
import { storedSequenceHash as approvalHash } from "../approval/hash";

type Reader = Pick<PgClient, "query">;

/** The hash of the sequence's stored content now, or null when the sequence is missing. */
export async function sendStoredSequenceHash(db: Reader, sequenceId: string): Promise<string | null> {
  const seq = await db.query<{ id: string }>("select id from sequences where id = $1", [sequenceId]);
  if (seq.rows.length === 0) return null;
  return approvalHash(db, sequenceId);
}
