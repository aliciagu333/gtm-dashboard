// Contract restore-hold (BP-13b, D483): BP-13's post-restore hold (settings_local.restore_hold,
// DB-101) as the app's launch (src/lib/recovery/launch.ts, BP-13b) calls it. Every restore,
// automatic or chosen, calls onRestored first; sending (BP-12a's gate) then refuses until
// catchUp has finished a Gmail SEARCH for replies since the backup's time (never history ids)
// and merged the add-only Drive suppression file. Home: BP-13 (src/lib/suppression/restore-hold.ts).
import type { Db } from "../db/open";

/** A reply the post-restore search found. Untrusted text: only the opt-out keyword net reads it. */
export interface FoundReply {
  personEmail: string;
  subject: string;
  text: string;
  receivedAtMs: number;
}
export type SearchReplies = (q: { afterMs: number }) => Promise<FoundReply[]>;

export interface RestoreHold {
  /** Sets the hold for a restore of a backup taken at backupAtMs. */
  onRestored(db: Db, o: { backupAtMs: number }): Promise<void>;
  active(db: Db): Promise<boolean>;
  /** Search + merge; clears the hold only when both finished. Never throws for a failed search: returns cleared false. */
  catchUp(db: Db, ws: string, o: { searchReplies: SearchReplies; nowMs: number }): Promise<{ cleared: boolean }>;
}
