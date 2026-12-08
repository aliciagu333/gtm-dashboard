// Type stub until BP-12a/BP-17 merge src/lib/send/can-send.ts (5h-finish plan; the .ts file wins
// once it exists, then delete this). Decision shape = the CT-W send-gate contract.
import type { Db } from "../db/open";
import type { GateDecision } from "../contracts/send-gate";
export declare function canSend(db: Db, item: { stepId: string; nowMs?: number }): Promise<GateDecision>;
