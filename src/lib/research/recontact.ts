/**
 * The recontact rule (GC-C5, DATA_MODEL §4 "lost or ended sequence -> watch"): an ended or lost
 * account comes back to watch only with a new verified trigger at least 90 days after the end,
 * and never when its contact is suppressed. The database trigger on accounts enforces the same.
 */
const DAY = 86_400_000;
export const RECONTACT_MIN_DAYS = 90;

export interface RecontactInput {
  endedAtMs: number | null;
  triggerAtMs: number | null;
  suppressed: boolean;
  nowMs: number;
}

export function recontactAllowed(i: RecontactInput): { ok: boolean; reason: string } {
  if (i.suppressed) return { ok: false, reason: "They opted out (suppressed), so they are never contacted again." };
  if (i.endedAtMs === null) return { ok: false, reason: "Only an ended or lost account can come back to watch." };
  if (i.triggerAtMs === null) return { ok: false, reason: "It needs a new verified trigger first." };
  if (i.triggerAtMs > i.nowMs) return { ok: false, reason: "The trigger's date is in the future." };
  if (i.triggerAtMs < i.endedAtMs + RECONTACT_MIN_DAYS * DAY) {
    return { ok: false, reason: `The new trigger must be at least ${RECONTACT_MIN_DAYS} days after the last contact ended.` };
  }
  return { ok: true, reason: "A new trigger came at least 90 days after the end." };
}
