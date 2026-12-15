"use client";

/**
 * The review queue for a teammate (BP-32 step 4, BP-33 COMPLY.review) on Today, in place of the
 * Owner's deck: only the Owner approves sends, so an Admin or Member never sees Approve. Each
 * prepared draft shows "Send to {Owner}" (ProposeButton, DRAFT.propose) for the account's owner, or,
 * with compliance review on, "Claims OK" / "Needs a change" (ComplianceReview) for a flagged reviewer.
 * Viewers do not get this queue (draft text stays private). Every change goes through the action
 * wrapper (proposals.ts, compliance.ts). Draft text is shown as plain text.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { canDo } from "@/lib/permissions/map";
import { PlainText } from "@/lib/ui/plain-text";
import { ProposeButton } from "./ProposeButton";
import { ComplianceReview, type ClaimsVerdict } from "../agency/ComplianceReview";

interface DraftRow {
  sequenceId: string;
  company: string;
  owned: boolean;
  subject: string;
  body: string;
  waiting: boolean;
}

async function sha256Hex(text: string): Promise<string> {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function TeamDrafts({ db, ctx, flags, nowMs }: { db: Db; ctx: ActionContext; flags: readonly string[]; nowMs: () => number }) {
  const [rows, setRows] = useState<DraftRow[] | null>(null);
  const [ownerName, setOwnerName] = useState("the Owner");
  const [complianceOn, setComplianceOn] = useState(false);

  const load = useCallback(async () => {
    const [{ loadTeam }, { readComplianceRequired }] = await Promise.all([import("@/lib/shared/team"), import("@/lib/agency/compliance")]);
    const team = await loadTeam(db, ctx.ws, nowMs());
    const owner = team.members.find((m) => m.role === "owner" && m.status === "active");
    const r = await db.query<{ id: string; company: string | null; owner_user_id: string | null; subject: string | null; body: string | null; waiting: boolean }>(
      `select s.id::text as id, a.name as company, a.owner_user_id::text as owner_user_id, mb.subject, mb.body,
              exists (select 1 from owner_requests q where q.sequence_id = s.id and q.status = 'waiting') as waiting
         from sequences s
         join accounts a on a.id = s.account_id
         left join sequence_steps st on st.sequence_id = s.id and st.step_no = 1
         left join lateral (select subject, body from message_bodies b where b.step_id = st.id order by b.version desc limit 1) mb on true
        where s.workspace_id = $1 and s.status in ('draft','ready')
        order by s.created_at
        limit 20`,
      [ctx.ws],
    );
    setOwnerName(owner?.label ?? "the Owner");
    setComplianceOn(await readComplianceRequired(db, ctx.ws));
    setRows(
      r.rows.map((x) => ({
        sequenceId: x.id,
        company: x.company ?? "An account",
        owned: !!ctx.actorId && x.owner_user_id === ctx.actorId,
        subject: x.subject ?? "",
        body: x.body ?? "",
        waiting: x.waiting,
      })),
    );
  }, [db, ctx.ws, ctx.actorId, nowMs]);
  useEffect(() => {
    void load();
  }, [load]);

  const reviewer = complianceOn && canDo(ctx.role, "compliance.review", { owned: false, flags, delegations: [] }).ok;
  const onDecide = (row: DraftRow) => async (verdict: ClaimsVerdict) => {
    const { recordComplianceVerdict } = await import("@/lib/agency/compliance");
    const r = await recordComplianceVerdict(db, ctx, { sequenceId: row.sequenceId, contentHash: await sha256Hex(`${row.subject}\n${row.body}`), verdict, flags, nowMs: nowMs() });
    return r.ok ? { ok: true } : { ok: false, message: r.message };
  };

  return (
    <section aria-labelledby="team-drafts-h">
      <h2 id="team-drafts-h">Drafts to send to {ownerName}</h2>
      <p className="wrap">Only {ownerName} approves sends. You can prepare drafts and send them for approval.</p>
      {rows === null ? (
        <p className="wrap">Loading drafts…</p>
      ) : rows.length === 0 ? (
        <p className="wrap">No drafts are waiting.</p>
      ) : (
        <ul className="plain-list">
          {rows.map((row) => (
            <li key={row.sequenceId} className="card">
              <p className="wrap">
                <strong>
                  <PlainText>{row.company}</PlainText>
                </strong>
                {row.subject ? (
                  <>
                    {" · "}
                    <PlainText>{row.subject}</PlainText>
                  </>
                ) : null}
              </p>
              <p className="wrap">
                <PlainText>{row.body}</PlainText>
              </p>
              {reviewer ? (
                <ComplianceReview ownerName={ownerName} onDecide={onDecide(row)} />
              ) : row.waiting ? (
                <p className="wrap">Waiting for {ownerName}</p>
              ) : canDo(ctx.role, "proposal.send", { owned: row.owned, delegations: [] }).ok ? (
                <ProposeButton db={db} ctx={ctx} sequenceId={row.sequenceId} before={row.body} after={row.body} ownerName={ownerName} nowMs={nowMs} />
              ) : (
                <p className="wrap muted">Only the account&rsquo;s owner can send it to {ownerName}.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
