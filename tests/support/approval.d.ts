// Type stub until BP-09 merges tests/support/approval.ts (5h-finish plan; the .ts file wins once it
// exists, then delete this). Only needsProvider tests use it.
import type { Db } from "./db";
export declare function seedSequence(
  db: Db,
  o?: { domain?: string; personName?: string; title?: string },
): Promise<{ ws: string; accountId: string; personId: string; sequenceId: string; stepIds: string[] }>;
export declare const FOUNDER_EMAIL: string;
export declare function approverCtx(ws: string, ...rest: unknown[]): import("../../src/lib/db/action").ActionContext;
