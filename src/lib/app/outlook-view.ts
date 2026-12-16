/**
 * Outlook and the other-channel tracks on the setup page and Settings -> Sending (BP-26).
 * INBOX.outlook (connect through MSAL's popup), INBOX.outlook.off (pause the mailbox as
 * disconnected; queued sends wait), TRACK.channel (tick a checklist item). Every write goes
 * through the action wrapper in the lib functions. Under e2e (window.__GTM_E2E__, never in
 * production) the fake MSAL client answers and `seedBp26` can start with Outlook connected.
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { connectOutlook, disconnectOutlook, loadMsal, OUTLOOK_CONNECT_MESSAGES, type MsalClient } from "@/lib/auth/microsoft";
import { OUTLOOK_NO_WATCHER_NOTE } from "@/lib/mail/outlook";
import { readChannelTracks, tickTrackItem, type ChannelTrack, type TrackView } from "@/lib/setup/tracks";

export interface Bp26E2E {
  outlookMsal?: "ok" | "consent_required" | "admin_approval";
  outlookConnected?: { queuedSends?: number };
}

export interface OutlookMailbox {
  id: string;
  address: string;
  disconnected: boolean;
}

export interface OutlookView {
  mailbox: OutlookMailbox | null;
  tracks: TrackView[];
  watcherNote: string;
  why: string;
}

export type OutlookOutcome = { ok: true; message: string } | { ok: false; message: string; manualPath: boolean };

export interface OutlookApi {
  load(): Promise<OutlookView>;
  connect(): Promise<OutlookOutcome>;
  disconnect(mailboxId: string): Promise<OutlookOutcome>;
  tick(track: ChannelTrack, itemKey: string, done: boolean): Promise<OutlookOutcome>;
}

const idem = (label: string) => `${label}:${crypto.randomUUID()}`;

async function readMailbox(db: Db, ws: string): Promise<OutlookMailbox | null> {
  const r = await db.query<{ id: string; address: string; paused_reason: string | null }>(
    "select id, address, paused_reason from mailboxes where workspace_id = $1 and mail_provider = 'outlook' order by connected_at desc limit 1",
    [ws],
  );
  const m = r.rows[0];
  return m ? { id: m.id, address: m.address, disconnected: m.paused_reason === "disconnected" } : null;
}

export function createOutlookApi(
  db: Db,
  ws: string,
  o: { nowMs: () => number; e2e: Bp26E2E | null; founderEmail: string; clientId: string },
): OutlookApi {
  const ctx: ActionContext = { role: "owner", ws, actorId: null };
  const msal = async (): Promise<MsalClient | null> => {
    if (o.e2e) {
      const { fakeMsalClient } = await import("@/fakes/outlook");
      return fakeMsalClient({ mode: o.e2e.outlookMsal ?? "ok", address: o.founderEmail, nowMs: o.nowMs });
    }
    if (!o.clientId) return null;
    return loadMsal(o.clientId, window.location.origin);
  };
  return {
    async load() {
      return { mailbox: await readMailbox(db, ws), tracks: await readChannelTracks(db, { ws }), watcherNote: OUTLOOK_NO_WATCHER_NOTE, why: OUTLOOK_CONNECT_MESSAGES.why };
    },
    async connect() {
      const client = await msal();
      if (!client) return { ok: false, message: "Outlook isn't set up on this site yet. Send by hand for now.", manualPath: true };
      const r = await connectOutlook(db, ctx, { msal: client, idempotencyId: idem("inbox.outlook"), nowMs: o.nowMs() });
      if (r.ok) return { ok: true, message: "Outlook connected." };
      return { ok: false, message: r.message, manualPath: "manualPath" in r && r.manualPath === true };
    },
    async disconnect(mailboxId) {
      const r = await disconnectOutlook(db, ctx, { mailboxId, idempotencyId: idem("inbox.outlook.off"), nowMs: o.nowMs() });
      return r.ok ? { ok: true, message: "Outlook disconnected. Nothing sends until you connect it again." } : { ok: false, message: r.message, manualPath: false };
    },
    async tick(track, itemKey, done) {
      const r = await tickTrackItem(db, ctx, { track, itemKey, done, idempotencyId: idem("track"), nowMs: o.nowMs() });
      return r.ok ? { ok: true, message: done ? "Ticked." : "Unticked." } : { ok: false, message: r.message, manualPath: false };
    },
  };
}

/**
 * E2E seed (never in production): an Outlook mailbox already connected through the real action
 * with the fake MSAL client, and `queuedSends` sends queued on it through the outbox's own queue.
 */
export async function seedBp26ForE2E(db: Db, ws: string, cfg: Bp26E2E | undefined, o: { nowMs: () => number; founderEmail: string }): Promise<void> {
  if (!cfg?.outlookConnected) return;
  if (await readMailbox(db, ws)) return;
  const { fakeMsalClient } = await import("@/fakes/outlook");
  const ctx: ActionContext = { role: "owner", ws, actorId: null };
  const r = await connectOutlook(db, ctx, { msal: fakeMsalClient({ address: o.founderEmail, nowMs: o.nowMs }), idempotencyId: "e2e.seed.outlook", nowMs: o.nowMs() });
  if (!r.ok || !r.data) return;
  const { queueSend } = await import("@/lib/send/outbox");
  for (let i = 0; i < (cfg.outlookConnected.queuedSends ?? 0); i++) {
    await queueSend(
      db,
      { ws, mailboxId: r.data.mailboxId, to: `dana${i + 1}@example.com`, subject: "Quick question", text: "Hi Dana", sendKey: `e2e:outlook:${i + 1}` },
      { nowMs: o.nowMs() },
    );
  }
}
