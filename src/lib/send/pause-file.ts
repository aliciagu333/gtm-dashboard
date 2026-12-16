/**
 * Pause from a device without the sending lock (D460, F-S4-10, DB-114). Only the lock holder
 * sends and every other device is read-only (BP-01b), so a pause pressed elsewhere is appended to
 * a separate add-only file in Drive appDataFolder (never inside the lock file). The sending
 * device reads the pause files every 30 seconds and before every send, applies each one to its
 * own database (workspace or mailbox pause, audit "send.pause"), and only it deletes them.
 */
import type { Db } from "@/lib/db/open";
import type { DriveTransport } from "@/lib/backup/drive";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";

export const PAUSE_POLL_MS = 30_000;
export const PAUSE_FILE_PREFIX = "gtm-pause-";
const KIND = "gtm-pause/1";

export const PAUSE_FILE_MESSAGES = {
  sent: (device: string) => `Paused — ${device} confirms within a minute`,
  driveDown: (device: string) => `Couldn't reach Drive — open ${device} and pause there`,
};

interface PauseRecord {
  kind: typeof KIND;
  ws: string;
  scope: "workspace" | "mailbox";
  mailboxId: string | null;
  atMs: number;
  id: string;
}

/**
 * A pause this device asked for through the file, held in memory only (this device is read-only,
 * so its database is never written). The status strip shows it as Paused until the sending
 * device's own pause reaches this device's copy (F-S4-10: neither device shows "Sending").
 */
const PENDING_TTL_MS = 10 * 60_000;
const pending = new WeakMap<Db, Map<string, { atMs: number; holderName: string }>>();

export function pendingPauseRequest(db: Db, ws: string, nowMs: number): { holderName: string } | null {
  const p = pending.get(db)?.get(ws);
  return p && nowMs - p.atMs < PENDING_TTL_MS ? { holderName: p.holderName } : null;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function driveError(resp: unknown): boolean {
  return !!resp && typeof resp === "object" && "error" in (resp as Record<string, unknown>);
}

/** On a device WITHOUT the sending lock: append a pause request for the sending device. */
export async function pauseFromOtherDevice(
  db: Db,
  ctx: ActionContext,
  i: { drive: DriveTransport; holderName: string; scope: "workspace" | "mailbox"; mailboxId?: string; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ message: string }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the Owner can pause sending." };
  if (i.scope === "mailbox" && !i.mailboxId) return { ok: false, code: "invalid", message: "Choose the mailbox to pause." };
  const rec: PauseRecord = { kind: KIND, ws: ctx.ws, scope: i.scope, mailboxId: i.mailboxId ?? null, atMs: i.nowMs, id: i.idempotencyId };
  try {
    const resp = await i.drive({ op: "files.create", name: `${PAUSE_FILE_PREFIX}${i.nowMs}-${globalThis.crypto.randomUUID()}.json`, bytes: enc.encode(JSON.stringify(rec)), parents: ["appDataFolder"] });
    if (driveError(resp)) return { ok: false, code: "invalid", message: PAUSE_FILE_MESSAGES.driveDown(i.holderName) };
  } catch {
    return { ok: false, code: "invalid", message: PAUSE_FILE_MESSAGES.driveDown(i.holderName) };
  }
  // The audit row for the Owner's press on this device (send.pause, via the pause file). The
  // sending device writes its own row when it applies the file to its database.
  if (!db.readOnly) {
    await runAction(db, ctx, {
      name: "send.pause",
      idempotencyId: i.idempotencyId,
      subject: i.scope === "mailbox" ? (i.mailboxId ?? ctx.ws) : ctx.ws,
      run: async () => ({ via: "pause_file_request" }),
    });
  }
  if (i.scope === "workspace") {
    const m = pending.get(db) ?? new Map<string, { atMs: number; holderName: string }>();
    m.set(ctx.ws, { atMs: i.nowMs, holderName: i.holderName });
    pending.set(db, m);
  }
  return { ok: true, applied: true, data: { message: PAUSE_FILE_MESSAGES.sent(i.holderName) } };
}

function parse(bytes: unknown): PauseRecord | null {
  try {
    const text = bytes instanceof Uint8Array ? dec.decode(bytes) : typeof bytes === "string" ? bytes : "";
    const r = JSON.parse(text) as PauseRecord;
    if (r?.kind !== KIND || typeof r.ws !== "string" || (r.scope !== "workspace" && r.scope !== "mailbox")) return null;
    return r;
  } catch {
    return null;
  }
}

/**
 * On the SENDING device: apply every pause file to the primary database, then delete it.
 * Fails safe: an unreadable Drive applies nothing and changes nothing (the next read retries).
 */
export async function applyPauseFile(db: Db, i: { drive: DriveTransport; nowMs: number }): Promise<{ applied: number }> {
  let listed: unknown;
  try {
    listed = await i.drive({ op: "files.list", q: `name contains '${PAUSE_FILE_PREFIX}'`, spaces: "appDataFolder" });
  } catch {
    return { applied: 0 };
  }
  if (driveError(listed)) return { applied: 0 };
  // Drive filters by name; a file that is not a pause record (wrong content) is never touched.
  const files = ((listed as { files?: Array<{ id: string; name?: string }> }).files ?? []).filter((f) => (f.name ?? "").startsWith(PAUSE_FILE_PREFIX));
  let applied = 0;
  for (const f of files) {
    let got: unknown;
    try {
      got = await i.drive({ op: "files.get", fileId: f.id });
    } catch {
      continue;
    }
    if (driveError(got)) continue;
    const rec = parse((got as { data?: unknown }).data ?? (got as { bytes?: unknown }).bytes);
    if (!rec) continue;
    const ws = (await db.query<{ id: string }>("select id from workspaces where id = $1", [rec.ws])).rows[0]?.id;
    if (ws) {
      await db.writeOnce(`send.pause.file:${rec.id}`, async (tx) => {
        if (rec.scope === "workspace") {
          await tx.query("update workspaces set paused_at = coalesce(paused_at, now()), paused_reason = coalesce(paused_reason, 'owner') where id = $1", [ws]);
        } else if (rec.mailboxId) {
          await tx.query("update mailboxes set paused_reason = coalesce(paused_reason, 'owner') where id = $1 and workspace_id = $2", [rec.mailboxId, ws]);
        }
        await tx.query("select audit_append($1, 'user', null, 'send.pause', $2, $3::jsonb)", [ws, rec.scope === "mailbox" ? rec.mailboxId : ws, JSON.stringify({ via: "pause_file" })]);
      });
      applied += 1;
    }
    try {
      await i.drive({ op: "files.delete", fileId: f.id });
    } catch {
      /* deleted at the next read; applying twice is a no-op */
    }
  }
  return { applied };
}
