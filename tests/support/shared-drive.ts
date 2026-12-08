// BP-32 multi-user fake Google Drive (D652): files and folders with per-user permissions (owner /
// writer / reader), lastModifyingUser and modifiedTime from an injected clock, a changes feed,
// trash and delete, writersCanShare, and Drive's pending-owner transfer. Errors mirror Drive's
// status codes (403 no permission, 404 not visible). A builder may widen it (D145), never an
// assertion. It is test support only and is never bundled.
export type DriveRole = "owner" | "writer" | "reader";

interface FileRec {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  content: string;
  createdTimeMs: number;
  modifiedTimeMs: number;
  lastModifyingUser: string;
  trashed: boolean;
  deleted: boolean;
  writersCanShare: boolean;
  permissions: Map<string, DriveRole>;
  pendingOwner: string | null;
  appProperties: Record<string, string>;
}

export class DriveError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function createFakeSharedDrive(opts: { nowMs?: () => number; quotaPer100s?: number } = {}) {
  const now = opts.nowMs ?? (() => 0);
  const files = new Map<string, FileRec>();
  const changes: Array<{ fileId: string; seq: number }> = [];
  const requests: Array<{ user: string; op: string; atMs: number }> = [];
  let n = 0;

  const norm = (e: string) => e.trim().toLowerCase();
  const RANK: Record<DriveRole, number> = { reader: 1, writer: 2, owner: 3 };
  /** A file's own permission, or the strongest one inherited from its folders (inherited owner acts as writer). */
  const effectiveRole = (f: FileRec, user: string): DriveRole | null => {
    let best: DriveRole | null = f.permissions.get(user) ?? null;
    for (const p of f.parents) {
      const parent = files.get(p);
      if (!parent || parent.deleted) continue;
      let r = effectiveRole(parent, user);
      if (r === "owner") r = "writer";
      if (r && (!best || RANK[r] > RANK[best])) best = r;
    }
    return best;
  };
  const visible = (f: FileRec, user: string) => !f.deleted && effectiveRole(f, user) !== null;
  const mustSee = (id: string, user: string) => {
    const f = files.get(id);
    if (!f || !visible(f, user)) throw new DriveError(404, "File not found");
    return f;
  };
  const mustWrite = (f: FileRec, user: string) => {
    const r = effectiveRole(f, user);
    if (r !== "owner" && r !== "writer") throw new DriveError(403, "The user does not have sufficient permissions for this file.");
  };
  const touch = (f: FileRec, user: string) => {
    f.modifiedTimeMs = now();
    f.lastModifyingUser = user;
    changes.push({ fileId: f.id, seq: changes.length + 1 });
  };
  const meta = (f: FileRec) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    parents: [...f.parents],
    createdTimeMs: f.createdTimeMs,
    modifiedTimeMs: f.modifiedTimeMs,
    lastModifyingUser: f.lastModifyingUser,
    trashed: f.trashed,
    writersCanShare: f.writersCanShare,
    appProperties: { ...f.appProperties },
  });

  function as(userEmail: string) {
    const user = norm(userEmail);
    const log = (op: string) => requests.push({ user, op, atMs: now() });
    return {
      user,
      async createFolder(name: string, parent?: string) {
        log("create");
        return this.createFile({ name, mimeType: "application/vnd.google-apps.folder", parent, content: "" });
      },
      async createFile(o: { name: string; mimeType?: string; parent?: string; content: string; appProperties?: Record<string, string> }) {
        log("create");
        if (o.parent) mustWrite(mustSee(o.parent, user), user);
        const id = `f${++n}`;
        const f: FileRec = {
          id,
          name: o.name,
          mimeType: o.mimeType ?? "application/json",
          parents: o.parent ? [o.parent] : [],
          content: o.content,
          createdTimeMs: now(),
          modifiedTimeMs: now(),
          lastModifyingUser: user,
          trashed: false,
          deleted: false,
          writersCanShare: true,
          permissions: new Map([[user, "owner"]]),
          pendingOwner: null,
          appProperties: { ...(o.appProperties ?? {}) },
        };
        files.set(id, f);
        changes.push({ fileId: id, seq: changes.length + 1 });
        return meta(f);
      },
      async getFile(id: string) {
        log("get");
        const f = mustSee(id, user);
        return { ...meta(f), content: f.content };
      },
      async updateFile(id: string, content: string) {
        log("update");
        const f = mustSee(id, user);
        mustWrite(f, user);
        f.content = content;
        touch(f, user);
        return meta(f);
      },
      async listChildren(folderId: string) {
        log("list");
        mustSee(folderId, user);
        return [...files.values()].filter((f) => f.parents.includes(folderId) && visible(f, user) && !f.trashed).map(meta);
      },
      async trashFile(id: string) {
        log("trash");
        const f = mustSee(id, user);
        mustWrite(f, user);
        f.trashed = true;
        touch(f, user);
      },
      async deleteFile(id: string) {
        log("delete");
        const f = mustSee(id, user);
        mustWrite(f, user);
        f.deleted = true;
        changes.push({ fileId: id, seq: changes.length + 1 });
      },
      async createPermission(id: string, p: { email: string; role: Exclude<DriveRole, "owner">; sendNotificationEmail?: boolean }) {
        log("share");
        const f = mustSee(id, user);
        const r = effectiveRole(f, user);
        if (r !== "owner" && !(r === "writer" && f.writersCanShare)) throw new DriveError(403, "Only the owner can share this file.");
        f.permissions.set(norm(p.email), p.role);
        touch(f, user);
        return { id: `perm-${norm(p.email)}`, role: p.role, notified: p.sendNotificationEmail !== false };
      },
      async updatePermission(id: string, email: string, role: Exclude<DriveRole, "owner">) {
        log("share");
        const f = mustSee(id, user);
        if (effectiveRole(f, user) !== "owner") throw new DriveError(403, "Only the owner can change access.");
        f.permissions.set(norm(email), role);
        touch(f, user);
      },
      async deletePermission(id: string, email: string) {
        log("share");
        const f = mustSee(id, user);
        if (effectiveRole(f, user) !== "owner") throw new DriveError(403, "Only the owner can remove access.");
        f.permissions.delete(norm(email));
        touch(f, user);
      },
      async listPermissions(id: string) {
        log("list");
        const f = mustSee(id, user);
        return [...f.permissions.entries()].map(([email, role]) => ({ email, role }));
      },
      async setWritersCanShare(id: string, on: boolean) {
        const f = mustSee(id, user);
        if (effectiveRole(f, user) !== "owner") throw new DriveError(403, "Only the owner can change sharing settings.");
        f.writersCanShare = on;
      },
      /** Drive's pending-owner step: the owner offers, the new owner must accept. */
      async offerOwnership(id: string, email: string) {
        const f = mustSee(id, user);
        if (effectiveRole(f, user) !== "owner") throw new DriveError(403, "Only the owner can transfer.");
        if (f.permissions.get(norm(email)) !== "writer") throw new DriveError(400, "The new owner must already be a writer.");
        f.pendingOwner = norm(email);
      },
      async acceptOwnership(id: string) {
        const f = mustSee(id, user);
        if (f.pendingOwner !== user) throw new DriveError(403, "No pending ownership for this user.");
        for (const [e, r] of f.permissions) if (r === "owner") f.permissions.set(e, "writer");
        f.permissions.set(user, "owner");
        f.pendingOwner = null;
        touch(f, user);
      },
      async getStartPageToken() {
        return String(changes.length);
      },
      async listChanges(pageToken: string) {
        log("changes");
        const from = Number(pageToken);
        const seen = new Set<string>();
        const out: Array<{ fileId: string; removed: boolean; file: ReturnType<typeof meta> | null }> = [];
        for (const c of changes.slice(from)) {
          if (seen.has(c.fileId)) continue;
          seen.add(c.fileId);
          const f = files.get(c.fileId);
          if (!f) continue;
          if (f.deleted || f.trashed) {
            if (effectiveRole(f, user) !== null) out.push({ fileId: f.id, removed: true, file: null });
            continue;
          }
          if (visible(f, user)) out.push({ fileId: f.id, removed: false, file: meta(f) });
        }
        return { changes: out, newStartPageToken: String(changes.length) };
      },
    };
  }

  return {
    as,
    files,
    requests,
    /** Direct inspection for tests (bypasses permissions). */
    peek(id: string) {
      const f = files.get(id);
      return f ? { ...meta(f), content: f.content, permissions: Object.fromEntries(f.permissions), pendingOwner: f.pendingOwner, deleted: f.deleted } : null;
    },
    roleOf(id: string, email: string) {
      const f = files.get(id);
      return f ? effectiveRole(f, norm(email)) : null;
    },
  };
}

export type FakeSharedDrive = ReturnType<typeof createFakeSharedDrive>;
export type DriveClient = ReturnType<FakeSharedDrive["as"]>;
