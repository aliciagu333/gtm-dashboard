/**
 * BP-09 deck feedback (F-S3-18): the toast after an approval, the counter, and the plain words
 * for every typed failure (UI-13, UI-16). Copy follows docs/design/UI_COPY.md.
 */
export function approvedToast(o: { personName: string; firstSendAtMs: number; zone: string }): string {
  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: o.zone }).format(o.firstSendAtMs);
  const parts = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: o.zone }).formatToParts(o.firstSendAtMs);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "";
  const ampm = (parts.find((p) => p.type === "dayPeriod")?.value ?? "").toLowerCase();
  return `Approved. First email ${day} ${hour}:${minute} ${ampm} their time to ${o.personName}. Undo`;
}

export function deckCounter(o: { position: number; total: number; approved: number }): string {
  return `${o.position} of ${o.total} · ${o.approved} approved`;
}

export const APPROVAL_MESSAGES = {
  forbidden: "Only the workspace Owner can approve, signed in with Google, by pressing Approve.",
  stale_version: "This changed. Review again",
  already_approved: "Already approved.",
  evidence_not_opened: "Check this one: open the evidence before approving.",
  suppressed: "Recipient opted out",
  already_sent: "Already sent – can't undo",
  not_approved: "Nothing to undo.",
  not_ready: "Some steps still need their checks before you can approve.",
  footer_missing: "An email is missing its footer (sender, postal address, privacy link, unsubscribe). Add it in setup or fix the draft, then approve.",
  email_invalid: "A recipient's email isn't verified.",
  not_found: "That item no longer exists.",
  batch_closed: "This summary is closed. Open Approve all again.",
  not_eligible: "This account no longer meets the bar for Approve all.",
  failed: "Not approved. Something went wrong; try again.",
  snoozed: "This account is snoozed. Bring it back to approve it.",
  disconfirm_missing: "One more answer needed: what argues against this account, or None found.",
} as const;

export type ApprovalCode = keyof typeof APPROVAL_MESSAGES;

export function approvalMessage(code: ApprovalCode | string): string {
  return (APPROVAL_MESSAGES as Record<string, string>)[code] ?? APPROVAL_MESSAGES.failed;
}
