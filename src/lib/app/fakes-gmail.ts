/**
 * E2E-only Gmail wiring (BP-03e). Loaded with import() only when Playwright set
 * window.__GTM_E2E__ outside a production build, so the fake never reaches a founder's bundle
 * path at first load. The real adapter runs unchanged against the in-browser fake Gmail.
 */
import { FakeGmail } from "@/fakes/gmail";
import { gmailConnectScopes } from "@/lib/mail/consent";
import { SCOPE } from "@/lib/auth/scopes";
import { heartbeatLabelName } from "@/lib/mail/watcher";
import type { GmailTransport } from "@/lib/mail/gmail";
import type { Db } from "@/lib/db/open";
import { queueSend } from "@/lib/send/outbox";

export function fakeGmailTransport(opts: { address: string; nowMs: () => number; watcherHeartbeatMinutesAgo?: number }): { transport: GmailTransport; fake: FakeGmail } {
  const fake = new FakeGmail({ address: opts.address, nowMs: opts.nowMs });
  if (typeof opts.watcherHeartbeatMinutesAgo === "number") {
    fake.addLabel(heartbeatLabelName(opts.nowMs() - opts.watcherHeartbeatMinutesAgo * 60_000), { hidden: true });
  }
  return { transport: fake.transport() as unknown as GmailTransport, fake };
}

/** What Google's consent pop-up answers for "Connect Gmail" in each e2e scenario. */
export function fakeGmailConsent(scenario: "success" | "partial_scopes" | "admin_block"): unknown {
  if (scenario === "admin_block") return { error: "access_denied", error_description: "admin_policy_enforced" };
  const scopes = scenario === "partial_scopes" ? gmailConnectScopes().filter((s) => s !== SCOPE.gmailSend) : gmailConnectScopes();
  return { access_token: "ya29.e2e-gmail", expires_in: 3599, scope: scopes.join(" "), token_type: "Bearer" };
}

/**
 * E2E seed: one send Gmail never confirmed, past the 10-minute reconcile window, so the Owner
 * card "Couldn't confirm this sent" shows. Built through the outbox's own queue, then moved
 * queued → sending → send_unknown through the exactly-once write path (BR-3) as the worker would.
 */
export async function seedUnknownSend(db: Db, o: { ws: string; mailboxId: string; nowMs: number }): Promise<void> {
  const q = await queueSend(
    db,
    { ws: o.ws, mailboxId: o.mailboxId, to: "dana@example.com", subject: "Quick question", text: "Hi Dana", sendKey: "e2e:unknown" },
    { nowMs: o.nowMs - 20 * 60_000 },
  );
  await db.writeOnce(`e2e.seed.unknown:${q.sendId}`, async (tx) => {
    await tx.query("update sends set status = 'sending', attempted_at = to_timestamp($2::double precision / 1000) where id = $1", [q.sendId, o.nowMs - 20 * 60_000]);
    await tx.query("update sends set status = 'send_unknown', needs_owner = true, reconcile_attempts = 3 where id = $1", [q.sendId]);
  });
}
