// Type stub until BP-11/BP-13 merge src/lib/suppression/suppress.ts (5h-finish plan; the .ts file
// wins once it exists, then delete this). Shape = the CT-W suppression-write contract.
import type { Db } from "../db/open";
import type { Suppressor } from "../contracts/suppression";
export declare function createSuppressor(db: Db, deps?: { drive?: unknown }): Suppressor;
