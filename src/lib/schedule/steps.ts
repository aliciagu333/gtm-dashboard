/**
 * Step shapes and step words (F-S4-13, F-S4-15, UI-15): what a sequence may hold and how each
 * step's state reads in plain words, including "Failed — not sent" with its reason.
 */
import type { Db } from "@/lib/db/open";
import type { Channel, StepStatus } from "@/lib/contracts/enums";

export const SEQUENCE_TOUCHES = { min: 4, max: 7 } as const;
export const SEQUENCE_EMAILS = { min: 3, max: 4 } as const;

/** 3–4 emails inside 4–7 touches (the stage template's shape, F-S4-13). */
export function sequenceShape(channels: readonly Channel[]): { ok: true } | { ok: false; reason: string } {
  const touches = channels.length;
  const emails = channels.filter((c) => c === "email").length;
  if (touches < SEQUENCE_TOUCHES.min || touches > SEQUENCE_TOUCHES.max) {
    return { ok: false, reason: `A sequence has 4 to 7 touches; this one has ${touches}.` };
  }
  if (emails < SEQUENCE_EMAILS.min || emails > SEQUENCE_EMAILS.max) {
    return { ok: false, reason: `A sequence has 3 or 4 emails; this one has ${emails}.` };
  }
  return { ok: true };
}

const WORDS: Record<StepStatus, string> = {
  draft: "Draft",
  ready: "Ready for your approval",
  approved: "Approved — waiting for a send time",
  scheduled: "Scheduled",
  preflight: "Checking before sending",
  sending: "Handing to Gmail",
  sent: "Sent",
  failed_not_sent: "Failed — not sent",
  send_unknown: "Unclear if sent — check your Sent folder",
  cancelled: "Cancelled",
  blocked: "Waiting",
  to_paste: "Ready to copy",
  pasted: "Copied — waiting for you to send it",
  marked_sent: "Sent by you",
};

export function wordsFor(status: StepStatus, reason: string | null): string {
  const base = WORDS[status] ?? status;
  const r = (reason ?? "").trim();
  if (status === "failed_not_sent") return `Failed — not sent: ${r || "Gmail refused this email. Nothing was sent."}`;
  if ((status === "blocked" || status === "cancelled") && r) return `${base}: ${r}`;
  return base;
}

/** The step's state in plain words, as every screen shows it. */
export async function stepWords(db: Db, stepId: string): Promise<string> {
  const r = await db.query<{ status: StepStatus; reason: string | null; cancel_reason: string | null }>(
    "select status, blocked_reason as reason, cancel_reason from sequence_steps where id = $1",
    [stepId],
  );
  if (!r.rows.length) return "Not found";
  const row = r.rows[0];
  return wordsFor(row.status, row.status === "cancelled" ? (row.cancel_reason ?? row.reason) : row.reason);
}
