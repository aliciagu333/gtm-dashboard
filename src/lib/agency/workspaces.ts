/**
 * Which workspace is open (BP-33, D661). The current workspace is the Drive folder the user opened
 * plus a valid role certificate for them; a value in the URL never picks it (DB-26). The list of
 * workspaces comes from Drive, never from a token or a stored session (DB-85). A device opens one
 * workspace database at a time: switching closes the open one first.
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";

export type ResolveResult = { ok: true; ws: string; role: string } | { ok: false; message: string };

export function resolveCurrentWorkspace(a: {
  urlWorkspace: string | null;
  openedFolderWorkspace: string | null;
  certificates: Record<string, { role: string; valid: boolean }>;
}): ResolveResult {
  const ws = a.openedFolderWorkspace;
  if (!ws) return { ok: false, message: "Open a workspace folder first." };
  const cert = a.certificates[ws];
  if (!cert || !cert.valid) return { ok: false, message: "You don't have a role in this workspace." };
  return { ok: true, ws, role: cert.role };
}

export function workspaceListSource(): "drive" {
  return "drive";
}

export interface OpenWorkspace {
  id: string;
  close(): Promise<void>;
}

export function createWorkspaceManager(o: { open: (id: string) => Promise<OpenWorkspace> }) {
  let current: OpenWorkspace | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  return {
    maxOpen: 1,
    get current(): string | null {
      return current?.id ?? null;
    },
    /** Closes the open workspace, then opens `id`. Calls run one after another, never together. */
    switchTo(id: string): Promise<OpenWorkspace> {
      const next = chain.then(async () => {
        if (current?.id === id) return current;
        if (current) {
          const old = current;
          current = null;
          await old.close();
        }
        current = await o.open(id);
        return current;
      });
      chain = next.catch(() => undefined);
      return next;
    },
  };
}

/** Every row of the open workspace's own tables, as JSON (DB-100: never another workspace's rows). */
export async function exportAgencyWorkspace(db: Db, ctx: ActionContext): Promise<Record<string, unknown[]>> {
  const t = await db.query<{ t: string }>(
    "select distinct table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'workspace_id' order by 1",
  );
  const out: Record<string, unknown[]> = {};
  out.workspaces = (await db.query("select * from workspaces where id = $1", [ctx.ws])).rows;
  for (const { t: table } of t.rows) {
    if (!/^[a-z_][a-z0-9_]*$/.test(table)) continue;
    out[table] = (await db.query(`select * from ${table} where workspace_id = $1`, [ctx.ws])).rows;
  }
  return out;
}
