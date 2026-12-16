// BP-12a: the one send gate under the name later prompts import (bp-13 to bp-15 tests use
// `@/lib/send/can-send`; BP-12a's own tests use `@/lib/send/gate`). Both paths stay (D451).
export {
  canSend,
  capLeftToday,
  mailboxCapLeft,
  createSendGate,
  createSendGateProvider,
  gateChecks,
  SEND_GATE_NOT_READY,
  type SendGateSource,
  runGate,
  sendBlockers,
  inSendWindow,
  GATE_ORDER,
  GATE_REASONS,
  SENDABLE_STATUSES,
  SEND_WINDOW,
  SEND_BLOCKER_LABELS,
  type GateCheck,
  type GateResult,
  type GateChecks,
  type GateDeps,
  type CheckOutcome,
  type SendBlocker,
  type SendBlockerKey,
} from "./gate";

import type { GateDecision } from "@/lib/contracts/send-gate";

/**
 * D472 (UI-13): the action-style answer later prompts and the UI read: a stable code per check and
 * the plain words the UI shows. Checks without their own code use the check id.
 */
export const CAN_SEND_CODES: Readonly<Record<string, string>> = {
  suppression: "suppressed",
  legal_footer: "footer_missing",
  email_valid: "invalid_email",
  restore_hold: "restore_hold",
};
export const CAN_SEND_MESSAGES: Readonly<Record<string, string>> = {
  suppressed: "Recipient opted out",
  restore_hold: "Checking for replies since your backup — sending resumes when done",
};
export type CodedGateResult = { ok: true } | { ok: false; code: string; reason: string; check: string; unknown: boolean };

export function withCode(r: GateDecision): CodedGateResult {
  if (r.ok) return { ok: true };
  const code = CAN_SEND_CODES[r.check] ?? r.check;
  return { ok: false, code, reason: CAN_SEND_MESSAGES[code] ?? r.reason, check: r.check, unknown: r.unknown };
}
