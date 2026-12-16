// CT-W/approvals-read (D203): BP-09's real reader (src/lib/approval/read.ts) passes the same
// conformance suite as the fake. The suite names workspaces, subjects and hashes with short labels;
// this harness maps each label to a real uuid / sha-256 and writes the rows the only way the
// database allows, behind approval_gate() (GC-A6), so the real reader reads real rows.
import { createHash } from "node:crypto";
import { approvalsConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";
import { createApprovalsReader } from "@/lib/approval/read";
import type { ApprovalsReader, ApprovalSubject } from "@/lib/contracts/approvals";

const uuidOf = (label: string) => {
  const h = createHash("sha256").update(label).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const hashOf = (label: string) => createHash("sha256").update(`content:${label}`).digest("hex");

approvalsConformance("real approvals reader (BP-09)", async (seed) => {
  const db = await openMemoryDb();
  const wsIds = new Map<string, string>();
  const ws = async (label: string) => {
    if (!wsIds.has(label)) {
      const id = uuidOf(`ws:${label}`);
      await db.raw.query("insert into workspaces (id, name) values ($1, $2) on conflict do nothing", [id, label]);
      await db.raw.query("insert into memberships (workspace_id, role, status) select $1, 'owner', 'active' where not exists (select 1 from memberships where workspace_id = $1)", [id]);
      wsIds.set(label, id);
    }
    return wsIds.get(label)!;
  };
  const hashes = new Map<string, string>();
  for (const { ws: w, approval, undone } of seed) {
    const id = await ws(w);
    hashes.set(hashOf(approval.contentHash), approval.contentHash);
    await db.raw.transaction(async (tx) => {
      await tx.query("select approval_gate($1::uuid, 'user', 'click', true, 'owner')", [id]);
      await tx.query(
        "insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, content_hash, rule_version) values ($1, $2, $3, $4, 'single', $5, 'test')",
        [id, approval.subject.type, uuidOf(`subject:${approval.subject.id}`), approval.subjectVersion, hashOf(approval.contentHash)],
      );
      if (undone) await tx.query("update approvals set undone_at = now(), void_reason = 'undo' where subject_id = $1", [uuidOf(`subject:${approval.subject.id}`)]);
    });
  }
  const real = createApprovalsReader(db);
  const sub = (s: ApprovalSubject): ApprovalSubject => ({ type: s.type, id: uuidOf(`subject:${s.id}`) });
  const wsId = (label: string) => wsIds.get(label) ?? uuidOf(`ws:${label}`);
  const reader: ApprovalsReader = {
    async live(w, s) {
      const a = await real.live(wsId(w), sub(s));
      return a ? { ...a, subject: s, contentHash: hashes.get(a.contentHash) ?? a.contentHash } : null;
    },
    coversCurrentContent: (w, s, h) => real.coversCurrentContent(wsId(w), sub(s), hashOf(h)),
  };
  return reader;
});
