/**
 * Client sign-off without a server (BP-33, F-S8-13, D660). The Owner (or the agency Admin) shares
 * one comment-free JSON file on Drive with the guest's Google account. The guest's page only reads
 * it until they press a button; the button writes their decisions into that file. The Owner's
 * device collects them: a decision counts only when Drive says the guest's own account last wrote
 * the file, before the share expired, and every field passes a strict schema. Anything else is
 * ignored and logged. Sign-off never approves a send and nothing is ever approved on silence: it
 * only clears the "sign-off missing" gate once every item is approved.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { auditAppend } from "@/lib/db/audit";
import type { SharedDrive } from "@/lib/shared/folder";
import { nowMs as clockNow } from "@/lib/clock";

export const SIGNOFF_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SIGNOFF_ITEMS = ["icp", "account_sample", "message_angles"] as const;
export type SignoffItem = (typeof SIGNOFF_ITEMS)[number];
export type Verdict = "approve" | "reject";
export interface Decision {
  item: SignoffItem;
  verdict: Verdict;
  note: string;
}
export const NOTE_MAX = 500;
export const SIGNOFF_FILE_KIND = "gtm-signoff";

export const ITEM_LABELS: Record<SignoffItem, string> = {
  icp: "Who we will contact (ideal customer)",
  account_sample: "A sample of the accounts",
  message_angles: "The message angles",
};

export const WRONG_ACCOUNT_MESSAGE = "This sign-off was shared with another address";
export const EXPIRED_MESSAGE = "This sign-off has expired. Ask the agency to share it again.";

interface SignoffFile {
  kind: typeof SIGNOFF_FILE_KIND;
  v: 1;
  guestEmail: string;
  items: { item: SignoffItem; label: string }[];
  expiresAtMs: number;
  status: "open" | "expired";
  decisions: unknown[];
}

const norm = (e: string) => e.trim().toLowerCase();
const isItem = (x: unknown): x is SignoffItem => (SIGNOFF_ITEMS as readonly unknown[]).includes(x);

/** The strict schema (SEC-09): exactly item, verdict, note; known item; note is text up to 500. */
export function parseDecisions(raw: unknown, allowed: readonly string[]): Decision[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > SIGNOFF_ITEMS.length) return null;
  const seen = new Set<string>();
  const out: Decision[] = [];
  for (const d of raw) {
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    const keys = Object.keys(d).sort().join(",");
    if (keys !== "item,note,verdict") return null;
    const x = d as Record<string, unknown>;
    if (!isItem(x.item) || !allowed.includes(x.item) || seen.has(x.item)) return null;
    if (x.verdict !== "approve" && x.verdict !== "reject") return null;
    if (typeof x.note !== "string" || x.note.length > NOTE_MAX) return null;
    seen.add(x.item);
    out.push({ item: x.item, verdict: x.verdict, note: x.note });
  }
  return out;
}

function parseFile(content: string): SignoffFile | null {
  try {
    const j = JSON.parse(content) as SignoffFile;
    return j && j.kind === SIGNOFF_FILE_KIND && Array.isArray(j.items) && typeof j.expiresAtMs === "number" ? j : null;
  } catch {
    return null;
  }
}

export async function createSignoffShare(
  drive: SharedDrive,
  db: Db,
  ctx: ActionContext,
  o: { guestEmail: string; items: SignoffItem[]; nowMs: number },
): Promise<ActionResult<{ fileId: string; expiresAtMs: number; shareId: string }>> {
  if (ctx.role !== "owner" && ctx.role !== "admin") return { ok: false, code: "forbidden", message: "Only the Owner or an Admin can ask for sign-off." };
  const guest = norm(o.guestEmail ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(guest)) return { ok: false, code: "invalid", message: "Enter the guest's Google email, like name@company.com." };
  const items = [...new Set(o.items)].filter(isItem);
  if (items.length === 0) return { ok: false, code: "invalid", message: "Choose what the guest signs off." };
  const expiresAtMs = o.nowMs + SIGNOFF_TTL_MS;
  const body: SignoffFile = {
    kind: SIGNOFF_FILE_KIND,
    v: 1,
    guestEmail: guest,
    items: items.map((item) => ({ item, label: ITEM_LABELS[item] })),
    expiresAtMs,
    status: "open",
    decisions: [],
  };
  const file = await drive.createFile({ name: "GTM sign-off.json", content: JSON.stringify(body), appProperties: { kind: SIGNOFF_FILE_KIND } });
  // Drive's permission is the guest's only key: no token, no password, no link to guess (D660).
  // No notification email from the app: the Owner tells the guest themselves.
  await drive.createPermission(file.id, { email: guest, role: "writer", sendNotificationEmail: false });
  const r = await runAction(db, ctx, {
    name: "signoff.create",
    idempotencyId: `signoff.create:${file.id}`,
    allowRoles: ["owner", "admin"],
    subject: file.id,
    run: async (tx) => {
      const row = await tx.query<{ id: string }>(
        "insert into signoff_shares (workspace_id, file_id, guest_email, items, expires_at, created_by) values ($1, $2, $3, $4, to_timestamp($5 / 1000.0), $6) returning id",
        [ctx.ws, file.id, guest, items, expiresAtMs, ctx.role],
      );
      return { fileId: file.id, expiresAtMs, shareId: row.rows[0].id };
    },
  });
  return r as ActionResult<{ fileId: string; expiresAtMs: number; shareId: string }>;
}

/** The guest's page: reads the file and writes nothing (SEC-14). A stranger gets Drive's 404. */
export async function openSignoff(
  drive: SharedDrive,
  o: { fileId: string },
): Promise<{ items: { item: SignoffItem; label: string }[]; expired: boolean; guestEmail: string; expiresAtMs: number }> {
  const f = await drive.getFile(o.fileId);
  const j = parseFile(f.content);
  if (!j) throw Object.assign(new Error("This is not a sign-off file."), { status: 400 });
  return { items: j.items.filter((x) => isItem(x.item)), expired: j.status === "expired" || clockNow() > j.expiresAtMs, guestEmail: j.guestEmail, expiresAtMs: j.expiresAtMs };
}

/** The guest's button: their decisions go into the shared file, written by their own account. */
export async function submitDecisions(drive: SharedDrive, o: { fileId: string; decisions: Decision[] }): Promise<void> {
  const f = await drive.getFile(o.fileId);
  const j = parseFile(f.content);
  if (j?.status === "expired") throw new Error(EXPIRED_MESSAGE);
  // A file someone else reshaped still takes the guest's own decisions; the Owner's device checks them.
  await drive.updateFile(o.fileId, JSON.stringify(j ? { ...j, decisions: o.decisions } : { kind: SIGNOFF_FILE_KIND, v: 1, decisions: o.decisions }));
}

type Ignored = { reason: "not_guest" | "schema" | "expired" | "revoked" | "unknown_share" };

interface ShareRow {
  id: string;
  workspace_id: string;
  guest_email: string;
  items: string[];
  expires_ms: number;
  revoked: boolean;
  last_seen: number | null;
}

async function shareBy(db: Pick<Db, "query">, where: "file_id" | "id", v: string): Promise<ShareRow | null> {
  const r = await db.query<ShareRow>(
    `select id, workspace_id, guest_email, items, (extract(epoch from expires_at) * 1000)::float8 as expires_ms,
            revoked_at is not null as revoked, last_seen_modified_ms::float8 as last_seen
       from signoff_shares where ${where} = $1`,
    [v],
  );
  const s = r.rows[0];
  return s ? { ...s, expires_ms: Number(s.expires_ms), last_seen: s.last_seen === null ? null : Number(s.last_seen) } : null;
}

/** Logs sign-off once every item's latest decision is approve; any latest reject un-logs it. */
async function refreshLogged(tx: Pick<Db, "query">, ws: string, share: ShareRow, atMs: number): Promise<void> {
  const r = await tx.query<{ item: string; verdict: string }>(
    `select distinct on (item) item, verdict from signoff_decisions where share_id = $1 order by item, decided_at desc, id desc`,
    [share.id],
  );
  const latest = new Map(r.rows.map((x) => [x.item, x.verdict]));
  const allApproved = share.items.every((i) => latest.get(i) === "approve");
  const anyReject = [...latest.values()].includes("reject");
  if (allApproved) {
    await tx.query("update workspaces set signoff_logged_at = coalesce(signoff_logged_at, to_timestamp($2 / 1000.0)) where id = $1", [ws, atMs]);
  } else if (anyReject) {
    await tx.query("update workspaces set signoff_logged_at = null where id = $1 and signoff_logged_at is not null", [ws]);
  }
}

async function insertDecisions(tx: Pick<Db, "query">, share: ShareRow, ds: Decision[], by: "guest" | "owner_on_behalf", atMs: number) {
  for (const d of ds) {
    await tx.query(
      "insert into signoff_decisions (workspace_id, share_id, item, verdict, note, recorded_by, decided_at) values ($1, $2, $3, $4, $5, $6, to_timestamp($7 / 1000.0))",
      [share.workspace_id, share.id, d.item, d.verdict, d.note, by, atMs],
    );
  }
}

/** The Owner's device reads the shared file and keeps only the guest's own, valid, in-time write. */
export async function collectDecisions(
  db: Db,
  drive: SharedDrive,
  o: { fileId: string; nowMs: number },
): Promise<{ accepted: Decision[]; ignored: Ignored[] }> {
  const share = await shareBy(db, "file_id", o.fileId);
  if (!share) return { accepted: [], ignored: [{ reason: "unknown_share" }] };
  if (share.revoked) return { accepted: [], ignored: [{ reason: "revoked" }] };
  const f = await drive.getFile(o.fileId);
  const j = parseFile(f.content);
  const expired = o.nowMs > share.expires_ms;
  if (expired && j && j.status !== "expired") {
    // Mirrors Drive's permission expiry: the guest's page shows "expired" from now on.
    await drive.updateFile(o.fileId, JSON.stringify({ ...j, status: "expired" }));
  }
  // Read the decisions even from a file someone reshaped: who wrote it is checked next.
  let raw: unknown = j?.decisions;
  if (!j) {
    try {
      raw = (JSON.parse(f.content) as { decisions?: unknown }).decisions;
    } catch {
      raw = undefined;
    }
  }
  if (!Array.isArray(raw) || raw.length === 0) return { accepted: [], ignored: [] };
  if (share.last_seen !== null && f.modifiedTimeMs <= share.last_seen) return { accepted: [], ignored: [] };

  let ignored: Ignored | null = null;
  let accepted: Decision[] = [];
  if (f.modifiedTimeMs > share.expires_ms) ignored = { reason: "expired" };
  else if (norm(f.lastModifyingUser) !== share.guest_email) ignored = { reason: "not_guest" };
  else {
    const parsed = parseDecisions(raw, share.items);
    if (!parsed) ignored = { reason: "schema" };
    else accepted = parsed;
  }
  await db.writeOnce(`signoff.collect:${share.id}:${f.modifiedTimeMs}`, async (tx) => {
    await tx.query("update signoff_shares set last_seen_modified_ms = $2 where id = $1", [share.id, f.modifiedTimeMs]);
    if (ignored) {
      await auditAppend(tx, { ws: share.workspace_id, actorKind: "system", actorId: null, action: `signoff.ignored_${ignored.reason}`, subject: share.id });
      return;
    }
    await insertDecisions(tx, share, accepted, "guest", o.nowMs);
    await refreshLogged(tx, share.workspace_id, share, o.nowMs);
    await auditAppend(tx, { ws: share.workspace_id, actorKind: "system", actorId: null, action: "signoff.decided", subject: share.id, detail: { items: accepted.length } });
  });
  return { accepted, ignored: ignored ? [ignored] : [] };
}

async function changeShare(
  db: Db,
  ctx: ActionContext,
  name: string,
  shareId: string,
  nowMs: number,
  drive: () => Promise<void>,
  sql: (tx: Pick<Db, "query">, s: ShareRow) => Promise<unknown>,
): Promise<ActionResult<{ expiresAtMs: number }>> {
  if (ctx.role !== "owner" && ctx.role !== "admin") return { ok: false, code: "forbidden", message: "Only the Owner or an Admin can change a sign-off." };
  const share = await shareBy(db, "id", shareId);
  if (!share || share.workspace_id !== ctx.ws) return { ok: false, code: "invalid", message: "That sign-off was not found." };
  if (share.revoked) return { ok: false, code: "invalid", message: "That sign-off was already revoked." };
  await drive();
  return (await runAction(db, ctx, {
      name,
      idempotencyId: `${name}:${shareId}:${nowMs}`,
      allowRoles: ["owner", "admin"],
      subject: shareId,
      run: async (tx) => {
        await sql(tx, share);
        const r = await tx.query<{ ms: number }>("select (extract(epoch from expires_at) * 1000)::float8 as ms from signoff_shares where id = $1", [shareId]);
        return { expiresAtMs: Number(r.rows[0].ms) };
      },
    })) as ActionResult<{ expiresAtMs: number }>;
}

/** Revoke: the guest's Drive permission goes, so the page is refused at once. */
export async function revokeSignoff(db: Db, drive: SharedDrive, ctx: ActionContext, o: { shareId: string; nowMs: number }) {
  const share = await shareBy(db, "id", o.shareId);
  return changeShare(
    db,
    ctx,
    "signoff.revoke",
    o.shareId,
    o.nowMs,
    async () => {
      if (share) await drive.deletePermission(await fileIdOf(db, o.shareId), share.guest_email);
    },
    (tx) => tx.query("update signoff_shares set revoked_at = to_timestamp($2 / 1000.0) where id = $1", [o.shareId, o.nowMs]),
  );
}

/** Extend: 30 more days from now, on the share and in the file the guest reads. */
export async function extendSignoff(db: Db, drive: SharedDrive, ctx: ActionContext, o: { shareId: string; nowMs: number }) {
  const until = o.nowMs + SIGNOFF_TTL_MS;
  return changeShare(
    db,
    ctx,
    "signoff.extend",
    o.shareId,
    o.nowMs,
    async () => {
      const id = await fileIdOf(db, o.shareId);
      const f = await drive.getFile(id);
      const j = parseFile(f.content);
      if (j) await drive.updateFile(id, JSON.stringify({ ...j, expiresAtMs: until, status: "open" }));
    },
    (tx) => tx.query("update signoff_shares set expires_at = to_timestamp($2 / 1000.0) where id = $1", [o.shareId, until]),
  );
}

async function fileIdOf(db: Pick<Db, "query">, shareId: string): Promise<string> {
  return (await db.query<{ f: string }>("select file_id as f from signoff_shares where id = $1", [shareId])).rows[0].f;
}

/** A guest without a Google account: the Owner records their decisions, marked as the Owner's. */
export async function recordOnBehalf(
  db: Db,
  ctx: ActionContext,
  o: { shareId: string; decisions: Decision[]; nowMs: number },
): Promise<ActionResult<{ recorded: number }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the Owner can record decisions for a guest." };
  const share = await shareBy(db, "id", o.shareId);
  if (!share || share.workspace_id !== ctx.ws || share.revoked) return { ok: false, code: "invalid", message: "That sign-off was not found." };
  const ds = parseDecisions(o.decisions, share.items);
  if (!ds) return { ok: false, code: "invalid", message: "Choose approve or reject for each item; notes up to 500 characters." };
  return runAction(db, ctx, {
    name: "signoff.recorded_by_owner",
    idempotencyId: `signoff.record:${o.shareId}:${o.nowMs}`,
    subject: o.shareId,
    run: async (tx) => {
      await insertDecisions(tx, share, ds, "owner_on_behalf", o.nowMs);
      await refreshLogged(tx, ctx.ws, share, o.nowMs);
      return { recorded: ds.length };
    },
  });
}

export async function listShares(db: Pick<Db, "query">, ws: string) {
  const r = await db.query<{ id: string; guest: string; expires_ms: number; revoked: boolean }>(
    `select id, guest_email as guest, (extract(epoch from expires_at) * 1000)::float8 as expires_ms, revoked_at is not null as revoked
       from signoff_shares where workspace_id = $1 order by created_at desc`,
    [ws],
  );
  return r.rows.map((x) => ({ ...x, expires_ms: Number(x.expires_ms) }));
}
