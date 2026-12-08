/**
 * BP-33 e2e agency fixture (client-only; runs only when Playwright set window.__GTM_E2E__, never in
 * normal use). An in-browser multi-user Drive (owner / writer / reader per file, inherited from the
 * folder, Drive's 404 for anyone without access) holds the agency folder, the client folders and the
 * sign-off file. `agency.as` picks this browser's seat, `agency.clients` seeds client workspaces,
 * `agency.signoff` seeds one sign-off share, `agency.month` seeds a fee line for the statement, and
 * `guest.sharedWith` seeds a sign-off file shared with that address and opens it as the signed-in
 * account. The real multi-account check is the needs-alicia step (D652, D666).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { runAction } from "@/lib/db/action";
import type { DeviceKey } from "@/lib/shared/merge";
import type { DriveFileMeta, SharedDrive } from "@/lib/shared/folder";
import { createAgency, createClientWorkspace, INVOICE_SETTINGS_FILE, type Agency } from "@/lib/agency/org";
import { SIGNOFF_FILE_KIND, ITEM_LABELS, SIGNOFF_ITEMS, SIGNOFF_TTL_MS } from "@/lib/agency/signoff";

export interface AgencyE2E {
  as?: "admin" | "owner";
  clients?: number;
  signoff?: "active" | "expired";
  complianceReviewer?: boolean;
  month?: boolean;
}

export interface AgencyEnv {
  drive: SharedDrive;
  agency: Agency | null;
  /** The sign-off file the guest page opens. */
  guestFileId: string | null;
}

type Role = "owner" | "writer" | "reader";
interface Rec extends DriveFileMeta {
  content: string;
  perms: Map<string, Role>;
}

const notFound = () => Object.assign(new Error("File not found"), { status: 404 });

/** A small in-browser Drive with per-user access; `as(user)` switches who is calling. */
export function memorySharedDrive(user: string, nowMs: () => number) {
  const files = new Map<string, Rec>();
  let seq = 0;
  let me = user.toLowerCase();
  const roleOf = (f: Rec, u: string): Role | null => {
    const own = f.perms.get(u) ?? null;
    if (own) return own;
    for (const p of f.parents) {
      const parent = files.get(p);
      if (parent && roleOf(parent, u)) return "writer";
    }
    return null;
  };
  const see = (id: string) => {
    const f = files.get(id);
    if (!f || !roleOf(f, me)) throw notFound();
    return f;
  };
  const meta = (f: Rec): DriveFileMeta => ({
    id: f.id,
    name: f.name,
    parents: [...f.parents],
    lastModifyingUser: f.lastModifyingUser,
    modifiedTimeMs: f.modifiedTimeMs,
    createdTimeMs: f.createdTimeMs,
    trashed: false,
  });
  const make = (name: string, content: string, parent?: string): Rec => {
    const t = nowMs() + seq;
    const f: Rec = {
      id: `e2e_file_${++seq}`,
      name,
      parents: parent ? [parent] : [],
      lastModifyingUser: me,
      modifiedTimeMs: t,
      createdTimeMs: t,
      trashed: false,
      content,
      perms: new Map([[me, "owner"]]),
    };
    files.set(f.id, f);
    return f;
  };
  const drive: SharedDrive & { as(u: string): void } = {
    get user() {
      return me;
    },
    as(u: string) {
      me = u.toLowerCase();
    },
    async createFolder(name, parent) {
      if (parent) see(parent);
      return meta(make(name, "", parent));
    },
    async createFile(o) {
      if (o.parent) see(o.parent);
      return meta(make(o.name, o.content, o.parent));
    },
    async getFile(id) {
      const f = see(id);
      return { ...meta(f), content: f.content };
    },
    async updateFile(id, content) {
      const f = see(id);
      if (roleOf(f, me) === "reader") throw Object.assign(new Error("Insufficient permissions"), { status: 403 });
      f.content = content;
      f.lastModifyingUser = me;
      f.modifiedTimeMs = Math.max(f.modifiedTimeMs + 1, nowMs());
      return meta(f);
    },
    async listChildren(folderId) {
      see(folderId);
      return [...files.values()].filter((f) => f.parents.includes(folderId) && roleOf(f, me)).map(meta);
    },
    async createPermission(id, p) {
      see(id).perms.set(p.email.trim().toLowerCase(), p.role);
      return {};
    },
    async deletePermission(id, email) {
      see(id).perms.delete(email.trim().toLowerCase());
    },
    async setWritersCanShare() {},
    async offerOwnership() {},
    async acceptOwnership() {},
    async getStartPageToken() {
      return "1";
    },
    async listChanges() {
      return { changes: [], newStartPageToken: "1" };
    },
  };
  return drive;
}

const E2E_DEVICE = { deviceId: "e2e-device", publicKey: "e2e", fingerprint: "e2e" } as unknown as DeviceKey;
const founderOf = (i: number) => `founder-${i}@client${i}.example`;
const ROSTER_NAMES = ["Acme", "Birch", "Cobalt", "Dune", "Ember"];

export async function seedAgencyForE2E(
  db: Db,
  ws: string,
  cfg: { email?: string; agency?: AgencyE2E; guest?: { sharedWith?: string } },
  nowMs: () => number,
): Promise<{ env: AgencyEnv; ctx: ActionContext | null }> {
  const me = (cfg.email ?? "founder@example.com").toLowerCase();
  const drive = memorySharedDrive(me, nowMs);
  if (cfg.guest?.sharedWith) {
    // The agency made the file and shared it with one address; this browser is whoever signed in.
    drive.as("ops@agency.example.com");
    const items = SIGNOFF_ITEMS.map((item) => ({ item, label: ITEM_LABELS[item] }));
    const f = await drive.createFile({
      name: "GTM sign-off.json",
      content: JSON.stringify({ kind: SIGNOFF_FILE_KIND, v: 1, guestEmail: cfg.guest.sharedWith.toLowerCase(), items, expiresAtMs: nowMs() + SIGNOFF_TTL_MS, status: "open", decisions: [] }),
      appProperties: { kind: SIGNOFF_FILE_KIND },
    });
    await drive.createPermission(f.id, { email: cfg.guest.sharedWith, role: "writer", sendNotificationEmail: false });
    drive.as(me);
    return { env: { drive, agency: null, guestFileId: f.id }, ctx: null };
  }
  const a = cfg.agency;
  if (!a) return { env: { drive, agency: null, guestFileId: null }, ctx: null };
  const agency = await createAgency(drive, { name: "Agency", ownerDevice: E2E_DEVICE });
  const ownerCtx: ActionContext = { role: "owner", ws, actorId: null };
  const n = a.clients ?? 0;
  for (let i = 1; i <= n; i++) {
    await createClientWorkspace(drive, { agency, clientName: ROSTER_NAMES[(i - 1) % ROSTER_NAMES.length], founderEmail: founderOf(i), nowMs: nowMs() });
  }
  if (a.month) {
    const inv = (await drive.listChildren(agency.folderId)).find((f) => f.name === INVOICE_SETTINGS_FILE);
    if (inv) await drive.updateFile(inv.id, JSON.stringify({ v: 1, feeLines: [{ id: "retainer", label: "Monthly retainer", amountUsd: 1500 }] }));
  }
  let signoffFile: string | null = null;
  if (n > 0 && a.signoff) {
    const exp = a.signoff === "expired" ? nowMs() - 1000 : nowMs() + SIGNOFF_TTL_MS;
    const items = SIGNOFF_ITEMS.map((item) => ({ item, label: ITEM_LABELS[item] }));
    const f = await drive.createFile({
      name: "GTM sign-off.json",
      content: JSON.stringify({ kind: SIGNOFF_FILE_KIND, v: 1, guestEmail: "cfo@acme.example", items, expiresAtMs: exp, status: "open", decisions: [] }),
      appProperties: { kind: SIGNOFF_FILE_KIND },
    });
    await drive.createPermission(f.id, { email: "cfo@acme.example", role: "writer", sendNotificationEmail: false });
    signoffFile = f.id;
  }
  if (n > 0) {
    // This device holds the first client's workspace. As the agency Admin, the founder's Owner seat waits.
    await runAction(db, ownerCtx, {
      name: "e2e.seed.agency",
      idempotencyId: `e2e-seed-agency:${ws}`,
      run: async (tx) => {
        await tx.query("update workspaces set agency_managed = true where id = $1", [ws]);
        if (a.as !== "owner") {
          await tx.query("update memberships set role = 'admin' where workspace_id = $1 and role = 'owner' and status = 'active'", [ws]);
          await tx.query("insert into memberships (workspace_id, role, status, invite_email) values ($1, 'owner', 'pending', $2)", [ws, founderOf(1)]);
          await tx.query("update workspaces set approver_choice = 'someone_else' where id = $1", [ws]);
        }
        if (signoffFile) {
          const exp = a.signoff === "expired" ? nowMs() - 1000 : nowMs() + SIGNOFF_TTL_MS;
          await tx.query(
            "insert into signoff_shares (workspace_id, file_id, guest_email, items, expires_at, created_by) values ($1, $2, 'cfo@acme.example', $3, to_timestamp($4 / 1000.0), 'admin')",
            [ws, signoffFile, [...SIGNOFF_ITEMS], exp],
          );
        }
        return null;
      },
    });
  }
  const role = n > 0 && a.as !== "owner" ? "admin" : "owner";
  const r = await db.query<{ user_id: string | null }>(
    "select user_id::text from memberships where workspace_id = $1 and role = $2 and status = 'active' order by created_at limit 1",
    [ws, role],
  );
  return { env: { drive, agency, guestFileId: null }, ctx: { role, ws, actorId: r.rows[0]?.user_id ?? null } };
}
