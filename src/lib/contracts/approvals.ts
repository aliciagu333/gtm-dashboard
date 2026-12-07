// Contract CT-W/approvals-read (D203; was CT-2 in D184): what BP-09's approval functions let
// other prompts read. BP-09 builds the real reader over `approvals` (src/lib/approval/read.ts).
// Read by BP-10, BP-11 (manual path copies approved items), BP-12a (canSend's approval check),
// BP-12b (Undo), BP-15 (reply approvals). Read-only on purpose: the only write paths are
// approve_sequence(), approve_bulk() and approve_reply() inside the database worker (GC-A6).

export type ApprovalSubjectType = "sequence" | "reply";

export interface ApprovalSubject {
  type: ApprovalSubjectType;
  id: string;
}

export interface LiveApproval {
  approvalId: string;
  subject: ApprovalSubject;
  subjectVersion: number;
  /** Hash the database worker computed from the stored content the Owner saw. */
  contentHash: string;
  method: "single" | "bulk";
  approvedAt: string;
}

export interface ApprovalsReader {
  /** The approval not undone or voided for this subject, or null. */
  live(ws: string, subject: ApprovalSubject): Promise<LiveApproval | null>;
  /** True only when a live approval exists AND its hash equals the content now stored. Any
   * edit after approval makes this false (GC-A2): canSend fails on false. */
  coversCurrentContent(ws: string, subject: ApprovalSubject, currentContentHash: string): Promise<boolean>;
}
