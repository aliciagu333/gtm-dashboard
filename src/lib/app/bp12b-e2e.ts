/**
 * BP-12b e2e seeding (client-only, loaded with import() only when Playwright set
 * window.__GTM_E2E__ outside a production build; never in normal use). Runs right after the
 * BP-11 seed (accounts, people and approved sequences come from its `outreach`). Every part
 * checks first, so a reload with the same config writes nothing new.
 *
 *   sending    "here": this device holds the sending lock (the verified backup and the send
 *              session are started in GtmApp, which owns the backup manager and the controller);
 *              { holder }: another named device holds it, so this one is read-only for sending
 *   scheduled  approved email steps get send times through the real scheduler (scheduleApproved)
 *   paused     "owner": the real pauseWorkspace action; "health": the workspace stop the send
 *              path writes on Gmail's project-wide limit (no product action sets it by hand)
 *   confirmation  returns the first approved sequence, for the send confirmation with Undo
 *   drive / operatorStatus  are honoured where the transports are built (GtmApp)
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { E2EConfig } from "./fakes-bridge";

const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
/** The other device's id in the registry when `sending: { holder }`. */
export const E2E_OTHER_DEVICE_ID = "e2e-other-device";

async function seedSendingLock(db: Db, cfg: E2EConfig, o: { deviceId: string; deviceName: string; nowMs: number }): Promise<void> {
  if (!cfg.sending) return;
  const { upsertDevice } = await import("@/lib/backup/devices");
  const held = await db.query<{ device_id: string }>("select device_id from devices where holds_send_lock");
  if (cfg.sending === "here") {
    if (held.rows.some((r) => r.device_id === o.deviceId)) return;
    await upsertDevice(db, { deviceId: o.deviceId, name: o.deviceName, holdsSendLock: true, nowMsIso: `e2e:${o.nowMs}` });
    return;
  }
  if (held.rows.some((r) => r.device_id === E2E_OTHER_DEVICE_ID)) return;
  await upsertDevice(db, { deviceId: E2E_OTHER_DEVICE_ID, name: cfg.sending.holder, holdsSendLock: true, nowMsIso: `e2e:${o.nowMs}` });
}

async function seedScheduled(db: Db, ws: string, cfg: E2EConfig, nowMs: number): Promise<void> {
  if (!cfg.scheduled || cfg.scheduled <= 0) return;
  const { scheduleApproved } = await import("@/lib/schedule/scheduler");
  await scheduleApproved(db, { ws, nowMs, seed: 1 });
}

async function seedPaused(db: Db, ws: string, cfg: E2EConfig, nowMs: number): Promise<void> {
  if (!cfg.paused) return;
  const w = await db.query<{ at: unknown }>("select paused_at as at from workspaces where id = $1", [ws]);
  if (w.rows[0]?.at) return;
  if (cfg.paused === "owner") {
    const { pauseWorkspace } = await import("@/lib/send/controls");
    await pauseWorkspace(db, ownerCtx(ws), { idempotencyId: `e2e-seed-pause:${ws}`, nowMs });
    return;
  }
  // As dispatch.ts's handleQuota (EM-17): the workspace stop plus its health event and audit row.
  await db.writeOnce(`e2e-seed-health-pause:${ws}`, async (tx) => {
    await tx.query("update workspaces set paused_at = coalesce(paused_at, now()), paused_reason = coalesce(paused_reason, 'health') where id = $1", [ws]);
    await tx.query("insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'workspace', $2, 'gmail_daily_limit', null, 'pause')", [ws, ws]);
    await tx.query("select audit_append($1, 'system', null, 'send.quota_paused', $2, $3::jsonb)", [ws, ws, JSON.stringify({ scope: "workspace" })]);
  });
}

async function firstApprovedSequence(db: Db, ws: string): Promise<string | null> {
  const r = await db.query<{ id: string }>(
    `select q.id from sequences q
      where q.workspace_id = $1 and exists (select 1 from sequence_steps s where s.sequence_id = q.id and s.channel = 'email')
      order by q.created_at, q.id limit 1`,
    [ws],
  );
  return r.rows[0]?.id ?? null;
}

/**
 * The live approval behind the confirmation's Undo. BP-11's outreach seed writes the steps as
 * approved without an approvals row, so the row is added here through the real Owner gate
 * (approval_gate, GC-A1/GC-A6) with the stored content hash, as BP-09's writeApproval records it.
 */
async function seedLiveApproval(db: Db, ws: string, sequenceId: string): Promise<void> {
  const live = await db.query("select 1 from approvals where subject_type = 'sequence' and subject_id = $1", [sequenceId]);
  if (live.rows.length) return;
  const [{ storedSequenceHash }, { RULE_VERSION }] = await Promise.all([import("@/lib/approval/hash"), import("@/lib/approval/approve")]);
  const { renderFooter } = await import("@/lib/compliance/footer");
  const legal = (
    await db.query<{ legal_entity: string; postal_address: string; privacy_url: string }>(
      "select legal_entity, postal_address, privacy_url from legal_identity where workspace_id = $1",
      [ws],
    )
  ).rows[0];
  await db.writeOnce(`e2e-seed-approval:${sequenceId}`, async (tx) => {
    // Part of the outreach fixture (as bp11-e2e writes it, triggers off for this step only): the
    // email bodies carry the full footer (GC-F1), as an approved sequence's do, so Undo can move
    // the steps back to ready.
    if (legal) {
      const footer = renderFooter(legal, { name: "Lane Founder", unsubscribeUrl: "https://gtm-dashboard.pages.dev/u/TOKEN" });
      await tx.query("set local session_replication_role = replica");
      await tx.query(
        `update message_bodies b set body = b.body || E'\n\n' || $2 from sequence_steps s
          where s.id = b.step_id and s.sequence_id = $1 and s.channel = 'email' and position($2 in b.body) = 0`,
        [sequenceId, footer],
      );
      await tx.query("set local session_replication_role = origin");
    }
    // BP-25 (D583): the fixture's card answers What argues against, as an approved one must.
    await tx.query(
      `insert into account_hypotheses (workspace_id, account_id, sentence, against_none_found, against_none_note)
       select s.workspace_id, s.account_id, 'Seeded card', true, 'Checked reviews and forums: nothing argues against.'
         from sequences s where s.id = $1 and not account_against_answered(s.account_id)`,
      [sequenceId],
    );
    await tx.query("select approval_gate($1, 'user', 'click', true, 'owner')", [ws]);
    const v = await tx.query<{ version: number }>("select version from sequences where id = $1", [sequenceId]);
    await tx.query(
      `insert into approvals (workspace_id, subject_type, subject_id, subject_version, approver_id, method, bulk_batch_id, content_hash, rule_version)
       values ($1, 'sequence', $2, $3, null, 'single', null, $4, $5)`,
      [ws, sequenceId, Number(v.rows[0]?.version ?? 1), await storedSequenceHash(tx, sequenceId), RULE_VERSION],
    );
  });
}

export async function seedBp12bForE2E(
  db: Db,
  ws: string,
  cfg: E2EConfig,
  o: { deviceId: string; deviceName: string; nowMs: number },
): Promise<{ confirmSequenceId: string | null }> {
  await seedSendingLock(db, cfg, o);
  await seedScheduled(db, ws, cfg, o.nowMs);
  await seedPaused(db, ws, cfg, o.nowMs);
  if (!cfg.confirmation) return { confirmSequenceId: null };
  const sequenceId = await firstApprovedSequence(db, ws);
  if (sequenceId) await seedLiveApproval(db, ws, sequenceId);
  return { confirmSequenceId: sequenceId };
}
