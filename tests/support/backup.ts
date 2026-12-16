// Unlocked test support (D133): an in-memory Google Drive appDataFolder and a real
// "restore into a throwaway database + count rows" helper, so backup/restore acceptance
// tests exercise the true round trip (dump → upload → download → checksum → restore → count)
// with the fakes, never the network.
import { PgliteClient } from "../../src/lib/db/client";
import type { DriveTransport } from "../../src/lib/backup/drive";

export interface MemoryDriveOptions {
  corrupt?: boolean; // flip a byte on download (checksum mismatch)
  truncate?: boolean; // drop the last byte on download
  quota?: boolean; // every create returns 403 storageQuotaExceeded
}

export interface MemoryDrive {
  transport: DriveTransport;
  files: Map<string, Uint8Array>;
}

/** An in-memory appDataFolder. `files.get` returns the stored bytes under `data`. */
export function memoryDrive(opts: MemoryDriveOptions = {}): MemoryDrive {
  const files = new Map<string, Uint8Array>();
  const names = new Map<string, string>();
  let seq = 0;
  const transport: DriveTransport = (req: Record<string, unknown>) => {
    const op = req.op as string;
    if (op === "files.create") {
      if (opts.quota) {
        return { error: { code: 403, message: "quota", errors: [{ reason: "storageQuotaExceeded", domain: "global" }] } };
      }
      const id = `drv_${++seq}`;
      files.set(id, req.bytes as Uint8Array);
      names.set(id, typeof req.name === "string" ? req.name : `${id}.enc`);
      return { id, name: req.name, parents: ["appDataFolder"] };
    }
    if (op === "files.get") {
      const id = req.fileId as string;
      const stored = files.get(id);
      if (!stored) return { error: { code: 404, message: "not found" } };
      let out = stored;
      if (opts.truncate) out = stored.slice(0, Math.max(0, stored.length - 1));
      if (opts.corrupt) {
        out = stored.slice();
        out[0] = out[0] ^ 0xff;
      }
      return { data: out };
    }
    if (op === "files.update") {
      // Drive's files.update replaces a file's content in place (BP-13's add-only suppression file).
      const id = req.fileId as string;
      if (!files.has(id)) return { error: { code: 404, message: "not found" } };
      files.set(id, req.bytes as Uint8Array);
      return { id, name: names.get(id) };
    }
    if (op === "files.list") {
      return { files: [...files.keys()].map((id) => ({ id, name: names.get(id) ?? `${id}.enc` })), incompleteSearch: false };
    }
    if (op === "files.delete") {
      files.delete(req.fileId as string);
      return {};
    }
    return { error: { code: 400, message: "unknown op" } };
  };
  return { transport, files };
}

/** Restore a dump into a throwaway in-memory PGlite and count the given tables. */
export async function restoreAndCount(bytes: Uint8Array): Promise<Record<string, number>> {
  const client = await PgliteClient.loadFromDump(new Blob([bytes as unknown as BlobPart]));
  try {
    const counts: Record<string, number> = {};
    for (const t of ["workspaces", "memberships", "settings_local", "audit_log", "diagnostics", "backups", "devices"]) {
      const r = await client.query<{ n: number }>(`select count(*)::int as n from ${t}`);
      counts[t] = Number(r.rows[0].n);
    }
    return counts;
  } finally {
    await client.close();
  }
}
