/**
 * BP-09 (UI-49, UI-09): the one approve policy the screen and the worker share. v1 has one
 * founder per workspace (D118): only the Owner approves (BP-32 adds the other roles' requests).
 */
import type { Role } from "../db/action";

export type ApprovableState = "ready" | "approved" | "blocked_after_edit" | "sent" | "not_ready";

export type Allowed = { allowed: true } | { allowed: false; reason: string };

export function canApprove(who: { role: Role }, item: { state: ApprovableState; unusual: readonly string[]; evidenceOpened: boolean }): Allowed {
  if (who.role !== "owner") return { allowed: false, reason: "Only the workspace Owner can approve." };
  if (item.state === "approved") return { allowed: false, reason: "Already approved." };
  if (item.state === "sent") return { allowed: false, reason: "Already sent." };
  if (item.state === "not_ready") return { allowed: false, reason: "Some steps still need their checks." };
  if (item.state !== "ready" && item.state !== "blocked_after_edit") return { allowed: false, reason: "This can't be approved." };
  if (item.unusual.length > 0 && !item.evidenceOpened) return { allowed: false, reason: "Check this one: open the evidence first." };
  return { allowed: true };
}
