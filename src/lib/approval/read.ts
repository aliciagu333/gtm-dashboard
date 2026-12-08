/**
 * CT-W/approvals-read (D203), BP-09's real reader over `approvals`. Read-only: the only write
 * paths are approveSequence(), confirmBulk() and (BP-15) the reply approval, all behind the gate.
 */
import type { PgClient } from "../db/client";
import type { ApprovalSubject, ApprovalsReader, LiveApproval } from "../contracts/approvals";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createApprovalsReader(db: Pick<PgClient, "query">): ApprovalsReader {
  const live = async (ws: string, subject: ApprovalSubject): Promise<LiveApproval | null> => {
    if (!UUID.test(ws) || !UUID.test(subject.id) || (subject.type !== "sequence" && subject.type !== "reply")) return null;
    const r = await db.query<{ id: string; subject_version: number; content_hash: string; method: "single" | "bulk"; at: string }>(
      `select id, subject_version, content_hash, method, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at from approvals
        where workspace_id = $1 and subject_type = $2 and subject_id = $3 and undone_at is null`,
      [ws, subject.type, subject.id],
    );
    const a = r.rows[0];
    if (!a) return null;
    return { approvalId: a.id, subject: { type: subject.type, id: subject.id }, subjectVersion: Number(a.subject_version), contentHash: a.content_hash, method: a.method, approvedAt: a.at };
  };
  return {
    live,
    async coversCurrentContent(ws, subject, currentContentHash) {
      const a = await live(ws, subject);
      return !!a && a.contentHash === currentContentHash;
    },
  };
}
