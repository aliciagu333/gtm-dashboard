// Contract CT-W/send-gate (D203): the one send gate BP-12a builds at src/lib/send/gate.ts
// (re-exported by src/lib/send/can-send.ts). The check ids and order are the tests-ahead
// branch's (tests-ahead/bp-12a, D451): operator flag first, then GUARDRAILS_CODE "One gate".
// Read by BP-08 (queue sizing: capLeftToday), BP-11 (Mark sent passes the same caps),
// BP-12b (scheduler), BP-13, BP-14 (canCopy shares the stops), BP-15 (reply sends), BP-26.
// Fail closed: any failed or unknown check leaves the item unsent with that check's reason.

export const GATE_CHECKS = [
  "operator",
  "kill_switch",
  "pauses",
  "sending_device",
  // BP-13 (DB-101, D470): after any restore, sending waits for the post-restore catch-up.
  "restore_hold",
  "owner",
  "approval",
  "suppression",
  "account_stopped",
  "reply_check_open",
  "reply_capture",
  "legal_footer",
  "email_valid",
  "region",
  "domain",
  "cap",
  "send_window",
] as const;
export type GateCheckId = (typeof GATE_CHECKS)[number];

export type GateDecision =
  | { ok: true }
  | { ok: false; check: GateCheckId; reason: string; unknown: boolean };

export interface SendGate {
  /** Every check, in GATE_CHECKS order, for one sequence step or reply send. */
  canSend(ws: string, item: { stepId: string }): Promise<GateDecision>;
  /** Emails this mailbox (or, without one, the workspace's sending mailboxes) may still send
   * today under the ramp and the per-domain cap; never below 0 (GC-B1, GC-B3, GC-J5). */
  capLeftToday(ws: string, mailboxId?: string): Promise<number>;
}
