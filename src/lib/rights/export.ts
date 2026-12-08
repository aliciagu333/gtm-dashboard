/**
 * Full workspace export (F-S9-05, D562). Built in the browser as a store-only .zip of one CSV per
 * table (the shared CSV writer, every cell safe in a spreadsheet) plus one JSON file with the raw
 * values, and downloaded straight to the founder's computer: never uploaded. Chromium streams it
 * to the chosen file; Firefox and WebKit build a Blob from per-table pieces. Only this workspace;
 * no AI key (it lives outside the database), Google token, pepper or device secret. Needs a Google
 * sign-in click within 5 minutes (SEC-45); one audit row per export, holding only the workspace id.
 */
import type { Db } from "../db/open";
import { runAction } from "../db/action";
import { csvField } from "@/lib/ui/csv";
import { recentSignIn, NEEDS_SIGN_IN_MESSAGE, type SignInMoment } from "../auth/step-up";
import { ZipWriter, type ByteSink } from "./zip";
import { notifyIn } from "../notify/notify";

/** About 1 GB: above this, Firefox and WebKit (no streaming to a file) say "Use Chrome". */
export const LARGE_EXPORT_BYTES = 1_000_000_000;
export const USE_CHROME_MESSAGE = "Use Chrome for very large exports.";

/** Tables never exported: device-local settings, write bookkeeping, secrets and backup bookkeeping. */
const EXCLUDED_TABLES = new Set(["settings_local", "idempotency_keys", "audit_heads", "founder_pepper", "app_meta", "devices", "backups"]);
/** Columns never exported, whatever table they are in. */
const SECRET_COLUMN = /token|secret|pepper|cipher|password|api_key/i;
const PAGE = 500;

export function chooseExportMode(o: { hasFileSystemAccess: boolean; estimatedBytes: number }): "stream" | "blob" | "use_chrome" {
  if (o.hasFileSystemAccess) return "stream";
  return o.estimatedBytes > LARGE_EXPORT_BYTES ? "use_chrome" : "blob";
}

interface TablePlan {
  table: string;
  columns: string[];
  where: string;
  order: string;
}

async function planTables(db: Db): Promise<TablePlan[]> {
  const r = await db.query<{ table_name: string; column_name: string }>(
    `select c.table_name, c.column_name from information_schema.columns c
       join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
      order by c.table_name, c.ordinal_position`,
  );
  const byTable = new Map<string, string[]>();
  for (const row of r.rows) {
    if (!byTable.has(row.table_name)) byTable.set(row.table_name, []);
    byTable.get(row.table_name)!.push(row.column_name);
  }
  const plans: TablePlan[] = [];
  for (const [table, cols] of [...byTable.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (EXCLUDED_TABLES.has(table)) continue;
    const scoped = table === "workspaces" ? "id" : cols.includes("workspace_id") ? "workspace_id" : null;
    if (!scoped) continue; // not workspace data (shared or device-level): never exported
    const columns = cols.filter((c) => !SECRET_COLUMN.test(c));
    plans.push({ table, columns, where: `"${scoped}" = $1`, order: cols.includes("id") ? `"id"` : columns.map((c) => `"${c}"`).join(", ") });
  }
  return plans;
}

const cellText = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

async function* pages(db: Db, ws: string, p: TablePlan): AsyncGenerator<Record<string, unknown>[]> {
  const cols = p.columns.map((c) => `"${c}"`).join(", ");
  for (let offset = 0; ; offset += PAGE) {
    const r = await db.query<Record<string, unknown>>(`select ${cols} from "${p.table}" where ${p.where} order by ${p.order} limit ${PAGE} offset ${offset}`, [ws]);
    if (r.rows.length === 0) return;
    yield r.rows;
    if (r.rows.length < PAGE) return;
  }
}

const enc = new TextEncoder();

async function* csvPieces(db: Db, ws: string, p: TablePlan): AsyncGenerator<Uint8Array> {
  yield enc.encode(p.columns.map(csvField).join(",") + "\r\n");
  for await (const rows of pages(db, ws, p)) {
    yield enc.encode(rows.map((row) => p.columns.map((c) => csvField(cellText(row[c]))).join(",") + "\r\n").join(""));
  }
}

async function* jsonPieces(db: Db, ws: string, plans: TablePlan[]): AsyncGenerator<Uint8Array> {
  yield enc.encode(`{"workspace_id":${JSON.stringify(ws)},"tables":{`);
  for (const [i, p] of plans.entries()) {
    yield enc.encode(`${i ? "," : ""}${JSON.stringify(p.table)}:[`);
    let first = true;
    for await (const rows of pages(db, ws, p)) {
      yield enc.encode((first ? "" : ",") + rows.map((row) => JSON.stringify(row)).join(","));
      first = false;
    }
    yield enc.encode("]");
  }
  yield enc.encode("}}");
}

export type ExportResult = { ok: true; files: string[] } | { ok: false; code: "needs_sign_in"; message: string };
export type BlobExportResult = { ok: true; files: string[]; blob: Blob } | { ok: false; code: "needs_sign_in"; message: string };

/** "stream" writes to the given sink (File System Access); "blob" returns the .zip as a Blob. */
export async function exportWorkspace<M extends "stream" | "blob">(
  db: Db,
  o: { ws: string; signIn: SignInMoment; mode: M; sink?: ByteSink },
): Promise<M extends "blob" ? BlobExportResult : ExportResult> {
  return exportAny(db, o) as Promise<M extends "blob" ? BlobExportResult : ExportResult>;
}

async function exportAny(db: Db, o: { ws: string; signIn: SignInMoment; mode: "stream" | "blob"; sink?: ByteSink }): Promise<ExportResult | BlobExportResult> {
  if (!recentSignIn(o.signIn)) return { ok: false, code: "needs_sign_in", message: NEEDS_SIGN_IN_MESSAGE };
  const chunks: Uint8Array[] = [];
  const sink: ByteSink =
    o.mode === "stream" && o.sink
      ? o.sink
      : {
          async write(b) {
            chunks.push(b.slice());
          },
          async close() {},
        };
  const plans = await planTables(db);
  const zip = new ZipWriter(sink);
  const files: string[] = [];
  for (const p of plans) {
    await zip.addFile(`${p.table}.csv`, csvPieces(db, o.ws, p));
    files.push(`${p.table}.csv`);
  }
  await zip.addFile("workspace.json", jsonPieces(db, o.ws, plans));
  files.push("workspace.json");
  await zip.finish();
  await runAction(db, { role: "owner", ws: o.ws }, {
    name: "export.workspace",
    idempotencyId: `export.workspace:${globalThis.crypto.randomUUID()}`,
    input: { files: files.length },
    subject: o.ws,
    run: async (tx) => {
      // SEC-35: an export is a security event; the founder sees it in the app (no body, no names).
      await notifyIn(tx, { ws: o.ws, type: "data_export", payload: { title: "Your workspace data was exported", link: "/data" }, realtime: false });
      return { files: files.length };
    },
  });
  if (o.mode === "blob") return { ok: true, files, blob: new Blob(chunks as BlobPart[], { type: "application/zip" }) };
  return { ok: true, files };
}
