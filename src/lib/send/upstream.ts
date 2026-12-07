/**
 * BP-12b's seam to modules that BP-11, BP-12a and BP-09 build in parallel (D203 contracts
 * wave; names agreed with those builders, D451/D462). Everything here FAILS CLOSED until the
 * real module is wired in: nothing is handed to Gmail and no approval is undone. When a provider
 * merges, replace its shim below with a re-export of the real module (one line each, D462).
 */
import type { Db } from "@/lib/db/open";
import type { GateCheckId } from "@/lib/contracts/send-gate";
import type { SendOutcome } from "./outbox";
import { NotBuiltError } from "@/lib/contracts/providers";

/** BP-11 (src/lib/compliance/optout.ts): the visible opt-out line every email carries (GC-D6, EM-43). */
export const OPT_OUT_LINE = "Reply STOP or click unsubscribe";

/** BP-11: `mailto:` unsubscribe for the founder's own address (GC-D6). */
export function unsubscribeMailto(from: string): string {
  return `mailto:${from}?subject=unsubscribe`;
}

/** BP-11: the opt-out footer lines placed after the founder's text and before any quote. */
export function optOutFooter(from: string): string {
  return `${OPT_OUT_LINE}: ${unsubscribeMailto(from)}`;
}

/** BP-12a (src/lib/send/dispatch.ts): one step through canSend and BP-03e's outbox. */
export type StepSendResult = SendOutcome | { result: "held"; check: GateCheckId; reason: string };

export async function sendStep(_db: Db, _i: { stepId: string }, _deps: unknown): Promise<StepSendResult> {
  return { result: "held", check: "operator", reason: "Sending isn't set up yet" };
}

/** BP-09 (src/lib/approval/approve.ts): Undo of a sequence approval (approved -> awaiting_owner). */
export async function undoApproval(_db: Db, _ctx: unknown, _i: { sequenceId: string; idempotencyId: string }): Promise<{ ok: true } | { ok: false; message: string }> {
  throw new NotBuiltError("approvals-read");
}
