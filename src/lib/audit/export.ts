/**
 * Audit view CSV export (BP-32 step 8, F-S8-06). Safe for Google Sheets and Excel: any cell that starts
 * with = + - @ (or a tab / carriage return) is prefixed with ' so it is shown as text, never run as a
 * formula; commas and quotes are quoted; line breaks inside a cell become spaces. The export itself is
 * logged. Owner and Admin only (PERMISSIONS "Export audit log").
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext } from "@/lib/db/action";
import { canDo } from "@/lib/permissions/map";
import { newId } from "@/lib/shared/roles";

export function csvSafeCell(v: unknown): string {
  let s = v == null ? "" : typeof v === "string" ? v : JSON.stringify(v);
  s = s.replace(/\r\n|\r|\n/g, " ");
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  if (/[",]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function exportAuditCsv(db: Db, ctx: ActionContext): Promise<string> {
  if (!canDo(ctx.role, "audit.export", { owned: false, delegations: [] }).ok) {
    throw new Error("You don't have permission to export the audit log.");
  }
  const rows = await db.query<{ at: string; actor_kind: string; actor_id: string | null; action: string; subject: string | null; detail: unknown }>(
    "select to_char(at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') as at, actor_kind, actor_id, action, subject, detail from audit_log where ws = $1 order by seq",
    [ctx.ws],
  );
  const lines = ["at,actor,action,subject,detail"];
  for (const r of rows.rows) {
    lines.push([r.at, r.actor_id ? `${r.actor_kind}:${r.actor_id}` : r.actor_kind, r.action, r.subject, r.detail].map(csvSafeCell).join(","));
  }
  const res = await runAction(db, ctx, {
    name: "audit.export.csv",
    idempotencyId: `audit.export:${newId()}`,
    allowRoles: ["owner", "admin"],
    subject: `${rows.rows.length} rows`,
    run: async () => null,
  });
  if (!res.ok) throw new Error(res.message);
  return lines.join("\n") + "\n";
}
