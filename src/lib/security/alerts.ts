/**
 * Security audit and alerts (SEC-35, browser rewrite D545). Repeated denied actions, Google or
 * Gmail connect, disconnect and scope loss, export, restore, sending-lock moves and workspace
 * deletion are written to the audit log and raise an in-app and browser notification for the
 * signed-in founder through BP-09's channel (notify-founder: no recipient, no body). The audit
 * row is written first; a notification failure never undoes it.
 */
import type { Db } from "../db/open";
import { auditAppend } from "../db/audit";
import { onActionDenied, type ActionContext } from "../db/action";
import { provider } from "../contracts/providers";
import { nowMs } from "../clock";

export const SECURITY_EVENTS = [
  "google.connect",
  "google.disconnect",
  "gmail.connect",
  "gmail.disconnect",
  "gmail.scope_lost",
  "data.export",
  "backup.restore",
  "send_lock.move",
  "workspace.delete",
] as const;
export type SecurityEvent = (typeof SECURITY_EVENTS)[number];

export const DENIAL_ALERT = { count: 20, windowMs: 60_000 } as const;

const TITLES: Record<SecurityEvent, string> = {
  "google.connect": "Your Google account was connected",
  "google.disconnect": "Your Google account was disconnected",
  "gmail.connect": "Gmail was connected",
  "gmail.disconnect": "Gmail was disconnected",
  "gmail.scope_lost": "Gmail permission was removed",
  "data.export": "Your data was exported",
  "backup.restore": "A backup was restored",
  "send_lock.move": "Sending moved to another tab or device",
  "workspace.delete": "Your workspace was deleted",
};

async function tell(ws: string, title: string): Promise<void> {
  try {
    await provider("notify-founder").notify(ws, { kind: "security", title, link: "/settings", safety: true });
  } catch {
    // Not built yet or failed: the audit row already records it.
  }
}

export async function recordSecurityEvent(db: Db, ws: string, kind: SecurityEvent): Promise<void> {
  await db.writeOnce(`security.${kind}:${ws}:${globalThis.crypto.randomUUID()}`, async (tx) => {
    await auditAppend(tx, { ws, actorKind: "user", action: `security.${kind}`, detail: {} });
  });
  await tell(ws, TITLES[kind]);
}

async function onDenied(db: Db, ctx: ActionContext, action: string): Promise<void> {
  if (db.readOnly) return;
  const t = nowMs();
  let alert = false;
  await db.writeOnce(`security.denied:${ctx.ws}:${globalThis.crypto.randomUUID()}`, async (tx) => {
    await auditAppend(tx, { ws: ctx.ws, actorKind: "user", actorId: ctx.actorId ?? null, action: "action.denied", subject: action, detail: { role: ctx.role } });
    const since = new Date(t - DENIAL_ALERT.windowMs).toISOString();
    const recent = await tx.query<{ n: number }>(
      "select count(*)::int as n from audit_log where ws = $1 and action = 'action.denied' and at >= $2",
      [ctx.ws, since],
    );
    const alerted = await tx.query<{ n: number }>(
      "select count(*)::int as n from audit_log where ws = $1 and action = 'security.denials' and at >= $2",
      [ctx.ws, since],
    );
    if (Number(recent.rows[0].n) >= DENIAL_ALERT.count && Number(alerted.rows[0].n) === 0) {
      alert = true;
      await auditAppend(tx, { ws: ctx.ws, actorKind: "system", action: "security.denials", detail: { count: Number(recent.rows[0].n) } });
    }
  });
  if (alert) await tell(ctx.ws, `${DENIAL_ALERT.count} actions were refused in a minute`);
}

/** Hooks the action wrapper's denials; returns the function that removes the hook. */
export function installSecurityAlerts(_db?: Db): () => void {
  return onActionDenied(onDenied);
}
