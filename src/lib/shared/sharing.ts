/**
 * Who receives what (BP-32, F-S8-12, F-S8-14). Each person's email sharing level is applied on their own
 * device before anything enters the shared logs, and coaching notes go only to the Owner and the first
 * sales hire. Viewers never receive ops; they read the view file.
 */
export type SharingLevel = "private" | "subject_only" | "shared";
export const SHARING_LEVELS: readonly SharingLevel[] = ["private", "subject_only", "shared"];

export interface SharedEmail {
  subject: string;
  body: string;
  from: string;
  at: number;
}

export function applySharingLevel(email: SharedEmail, level: SharingLevel): SharedEmail | { subject: string; at: number } | null {
  if (level === "shared") return email;
  if (level === "subject_only") return { subject: email.subject, at: email.at };
  return null;
}

export interface TeamMember {
  userId: string;
  role: string;
  firstSalesHire?: boolean;
}

export function opRecipients(op: { type: string }, members: readonly TeamMember[]): string[] {
  if (op.type === "kit.coaching_note") return members.filter((m) => m.role === "owner" || m.firstSalesHire).map((m) => m.userId);
  return members.filter((m) => m.role !== "viewer").map((m) => m.userId);
}
