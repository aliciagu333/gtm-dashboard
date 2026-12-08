// Type stub until BP-09 merges src/lib/notify/notify.ts (5h-finish plan: stub to the contract;
// TypeScript prefers the .ts file once it exists, then this file can be deleted). Only BP-23's
// needsProvider tests import it, and they skip until BP-09 is on main.
import type { Db } from "../db/open";
export declare const REALTIME_TYPES: readonly string[];
export declare function notify(
  db: Db,
  o: { ws: string; type: string; subjectId: string; counts?: Record<string, number> },
): Promise<{ ok: boolean; realtime: boolean }>;
