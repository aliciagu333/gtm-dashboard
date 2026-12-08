/**
 * Founder input as evidence (F-S2-14, BP-25, D580). The founder imports their own users,
 * waitlist, wins or losses as a CSV file. Each usable row lands as one `sources` row with kind
 * and provenance `founder_input` (trusted: it skips QX), so it can be cited like any other
 * evidence. Personal data rules (Tier 1, D580):
 *  - every address passes is_suppressed() (BP-05a's real check on suppression_global, the same
 *    query the suppression-check provider runs) before anything is created from it; a
 *    suppressed address is skipped and named, and nothing about it is stored;
 *  - no `people` row is ever created here: only BP-06's contact finder, the region gate and
 *    Owner approval make a sendable person;
 *  - a cell a spreadsheet would run as a formula (= + - @, tab, CR) is stored neutralised
 *    (SEC-31's writer rule, applied on the way in).
 * More than MAX_IMPORT_ROWS rows: the whole file is refused and nothing is imported.
 * parseFounderCsv is pure and DOM-free so the screen can run it in a Web Worker.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { escapeCsvCell, unescapeCsvCell } from "../ui/csv";
import { bulkHasher, normalizeEmail } from "../suppression/hash";
import { emailDomain, normalizeDomain } from "../research/domain";
import { isBlockedUrl } from "../research/denylist";

export const MAX_IMPORT_ROWS = 50_000;

export type FounderImportKind = "users" | "waitlist" | "wins" | "losses";
export const FOUNDER_IMPORT_KINDS: readonly FounderImportKind[] = ["users", "waitlist", "wins", "losses"];

/** Founder rows are cited at this reserved, never-resolving host (RFC 2606 `.invalid`). */
export const FOUNDER_HOST = "founder-input.invalid";
const URL_PREFIX = `https://${FOUNDER_HOST}/import/`;

export interface BadRow {
  /** Spreadsheet line number: the header is row 1. */
  row: number;
  reason: string;
}

export interface ParsedFounderCsv {
  header: string[];
  rows: { line: number; cells: Record<string, string> }[];
  bad: BadRow[];
}

export const IMPORT_MESSAGES = {
  tooMany: `This file has more than ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows. Split it into smaller files and import them one at a time.`,
  empty: "This file is empty.",
  columns: 'The file needs a "name" column and an "email" column.',
  kind: "Choose what this list is: users, waitlist, wins or losses.",
  quote: "A quote mark in this row isn't closed properly, so its values may be split wrongly.",
  name: "This row has no name.",
  email: "The email address in this row doesn't look right.",
  domain: "The company website in this row doesn't look right.",
} as const;

// ---------------------------------------------------------------------------------------
// Parsing (pure)
// ---------------------------------------------------------------------------------------

function detectDelimiter(text: string): string {
  let comma = 0;
  let semi = 0;
  let tab = 0;
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inQuote = !inQuote;
    else if (inQuote) continue;
    else if (c === "\n" || c === "\r") break;
    else if (c === ",") comma++;
    else if (c === ";") semi++;
    else if (c === "\t") tab++;
  }
  if (semi > comma && semi >= tab) return ";";
  if (tab > comma && tab > semi) return "\t";
  return ",";
}

/** RFC 4180 records: fields, plus whether a quote was left open or closed badly. */
function records(text: string, delim: string): { fields: string[]; broken: boolean }[] {
  const out: { fields: string[]; broken: boolean }[] = [];
  let fields: string[] = [];
  let field = "";
  let broken = false;
  let i = 0;
  const n = text.length;
  const endRecord = () => {
    fields.push(field);
    field = "";
    if (!(fields.length === 1 && fields[0] === "" && !broken)) out.push({ fields, broken });
    fields = [];
    broken = false;
  };
  while (i < n) {
    const c = text[i];
    if (c === '"' && field === "") {
      // Quoted field.
      i++;
      let closed = false;
      while (i < n) {
        const q = text.indexOf('"', i);
        if (q < 0) {
          field += text.slice(i);
          i = n;
          break;
        }
        field += text.slice(i, q);
        if (text[q + 1] === '"') {
          field += '"';
          i = q + 2;
        } else {
          i = q + 1;
          closed = true;
          break;
        }
      }
      if (!closed) broken = true;
      // Text after a closing quote, before the delimiter: keep it, report the row.
      while (i < n && text[i] !== delim && text[i] !== "\n" && text[i] !== "\r") {
        broken = true;
        field += text[i];
        i++;
      }
      continue;
    }
    if (c === delim) {
      fields.push(field);
      field = "";
      i++;
    } else if (c === "\r" || c === "\n") {
      endRecord();
      i += c === "\r" && text[i + 1] === "\n" ? 2 : 1;
    } else {
      let j = i;
      while (j < n && text[j] !== delim && text[j] !== "\r" && text[j] !== "\n") j++;
      field += text.slice(i, j);
      i = j;
    }
  }
  if (field !== "" || fields.length > 0) endRecord();
  return out;
}

/** Parses a founder CSV. Pure: no DOM, no database, so it runs in a Web Worker. */
export function parseFounderCsv(text: string): ParsedFounderCsv {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const recs = records(body, detectDelimiter(body));
  if (recs.length === 0) return { header: [], rows: [], bad: [] };
  const header = recs[0].fields.map((h, i) => h.trim() || `column ${i + 1}`);
  const rows: ParsedFounderCsv["rows"] = [];
  const bad: BadRow[] = [];
  for (let k = 1; k < recs.length; k++) {
    const line = k + 1; // spreadsheet row: the header is row 1
    const r = recs[k];
    if (r.broken) {
      bad.push({ row: line, reason: IMPORT_MESSAGES.quote });
      continue;
    }
    const extra = r.fields.slice(header.length).some((v) => v.trim() !== "");
    if (r.fields.length < header.length || extra) {
      bad.push({ row: line, reason: `This row has ${r.fields.length} values but the file has ${header.length} columns.` });
      continue;
    }
    rows.push({ line, cells: Object.fromEntries(header.map((h, i) => [h, r.fields[i] ?? ""])) });
  }
  return { header, rows, bad };
}

// ---------------------------------------------------------------------------------------
// Neutralising and the stored row text
// ---------------------------------------------------------------------------------------

/** One cell as stored: line breaks flattened, trimmed, formula prefixes neutralised (SEC-31). */
export function neutralCell(value: string): string {
  return escapeCsvCell(value.replace(/[\r\n]+/g, " ").trim());
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DOMAIN_KEYS = ["company_domain", "domain", "company domain", "website", "company website"];

function pick(cells: Record<string, string>, keys: readonly string[]): string {
  const lower = Object.fromEntries(Object.entries(cells).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const k of keys) if (lower[k] !== undefined) return lower[k];
  return "";
}

/** A founder row as it is read back from its stored source (the champion graph reads it). */
export interface FounderRow {
  sourceId: string;
  importId: string;
  kind: FounderImportKind;
  row: number;
  name: string;
  email: string;
  domain: string;
  note: string;
  createdAt: string;
}

function snapshotFor(header: string[], cells: Record<string, string>, fixed: { name: string; email: string; domain: string }): string {
  const lines = [`name: ${neutralCell(fixed.name)}`, `email: ${neutralCell(fixed.email)}`, `company_domain: ${neutralCell(fixed.domain)}`];
  const skip = new Set(["name", "email", ...DOMAIN_KEYS]);
  for (const h of header) {
    if (skip.has(h.trim().toLowerCase())) continue;
    lines.push(`${neutralCell(h)}: ${neutralCell(cells[h] ?? "")}`);
  }
  return lines.join("\n");
}

function readSnapshot(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const at = line.indexOf(": ");
    const k = at < 0 ? line.replace(/:$/, "") : line.slice(0, at);
    const v = at < 0 ? "" : line.slice(at + 2);
    if (!(k in out)) out[k] = unescapeCsvCell(v);
  }
  return out;
}

function parseUrl(url: string): { importId: string; kind: FounderImportKind; row: number } | null {
  if (!url.startsWith(URL_PREFIX)) return null;
  const [importId, kind, rowWord, row] = url.slice(URL_PREFIX.length).split("/");
  if (rowWord !== "row" || !FOUNDER_IMPORT_KINDS.includes(kind as FounderImportKind)) return null;
  return { importId, kind: kind as FounderImportKind, row: Number(row) };
}

type Reader = Pick<PgClient, "query">;

/** Every founder row of the workspace, oldest import first, in row order. */
export async function readFounderRows(db: Reader, ws: string, opts: { importId?: string } = {}): Promise<FounderRow[]> {
  const r = await db.query<{ id: string; url: string; snapshot_text: string; created_at: string }>(
    `select id, url, snapshot_text, created_at::text as created_at from sources
      where workspace_id = $1 and provenance = 'founder_input' and kind = 'founder_input' and url like $2
      order by created_at`,
    [ws, opts.importId ? `${URL_PREFIX}${opts.importId}/%` : `${URL_PREFIX}%`],
  );
  const out: FounderRow[] = [];
  for (const s of r.rows) {
    const at = parseUrl(s.url);
    if (!at) continue;
    const f = readSnapshot(s.snapshot_text ?? "");
    out.push({
      sourceId: s.id,
      importId: at.importId,
      kind: at.kind,
      row: at.row,
      name: f.name ?? "",
      email: f.email ?? "",
      domain: f.company_domain ?? "",
      note: f.note ?? "",
      createdAt: s.created_at,
    });
  }
  // Oldest import first; inside one import, spreadsheet row order.
  return out.sort((a, b) => (a.createdAt !== b.createdAt ? (a.createdAt < b.createdAt ? -1 : 1) : a.importId !== b.importId ? (a.importId < b.importId ? -1 : 1) : a.row - b.row));
}

// ---------------------------------------------------------------------------------------
// Import (Owner action)
// ---------------------------------------------------------------------------------------

export interface ImportFounderInput {
  kind: FounderImportKind;
  fileName: string;
  text: string;
  idempotencyId: string;
  nowMs: number;
}

export interface ImportFounderOut {
  importId: string;
  imported: number;
  bad: BadRow[];
  skippedSuppressed: { row: number; email: string }[];
}

export type ImportFounderResult = ActionResult<ImportFounderOut> | { ok: false; code: "too_many_rows"; message: string };

interface Candidate {
  row: number;
  name: string;
  email: string;
  domain: string;
  snapshot: string;
}

async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Which candidates is_suppressed() names (address, its own domain, or the company domain). */
async function suppressedRows(tx: PgClient, list: Candidate[]): Promise<Set<number>> {
  const out = new Set<number>();
  if (list.length === 0) return out;
  const h = await bulkHasher(tx);
  const CHUNK = 5_000;
  for (let i = 0; i < list.length; i += CHUNK) {
    const part = list.slice(i, i + CHUNK);
    const emails: string[] = [];
    const emailDomains: string[] = [];
    const companies: string[] = [];
    for (const c of part) {
      emails.push(await h.email(c.email));
      emailDomains.push(await h.domain(emailDomain(c.email) ?? c.email.split("@")[1] ?? c.email));
      companies.push(await h.domain(c.domain));
    }
    const r = await tx.query<{ i: number }>(
      `select (t.i - 1)::int as i from unnest($1::text[], $2::text[], $3::text[]) with ordinality as t(e, d, c, i)
        where is_suppressed(t.e, t.d) or is_suppressed(null, t.c)`,
      [emails, emailDomains, companies],
    );
    for (const x of r.rows) out.add(part[Number(x.i)].row);
  }
  return out;
}

export async function importFounderEvidence(db: Db, ctx: ActionContext, input: ImportFounderInput): Promise<ImportFounderResult> {
  const text = typeof input.text === "string" ? input.text : "";
  const parsed = parseFounderCsv(text);
  const total = parsed.rows.length + parsed.bad.length;
  if (total > MAX_IMPORT_ROWS) return { ok: false, code: "too_many_rows", message: IMPORT_MESSAGES.tooMany };

  const lowerHeader = parsed.header.map((h) => h.toLowerCase());
  const validate = (): true | string => {
    if (!FOUNDER_IMPORT_KINDS.includes(input.kind)) return IMPORT_MESSAGES.kind;
    if (parsed.header.length === 0) return IMPORT_MESSAGES.empty;
    if (!lowerHeader.includes("name") || !lowerHeader.includes("email")) return IMPORT_MESSAGES.columns;
    return true;
  };

  const bad: BadRow[] = [...parsed.bad];
  const candidates: Candidate[] = [];
  if (validate() === true) {
    for (const r of parsed.rows) {
      const name = pick(r.cells, ["name"]).replace(/\s+/g, " ").trim();
      const email = normalizeEmail(pick(r.cells, ["email"]));
      const rawDomain = pick(r.cells, DOMAIN_KEYS).trim();
      if (!name) {
        bad.push({ row: r.line, reason: IMPORT_MESSAGES.name });
        continue;
      }
      if (!EMAIL_RE.test(email) || emailDomain(email) === null) {
        bad.push({ row: r.line, reason: IMPORT_MESSAGES.email });
        continue;
      }
      const domain = rawDomain ? normalizeDomain(rawDomain) : emailDomain(email);
      if (domain === null || isBlockedUrl(`https://${domain}/`)) {
        bad.push({ row: r.line, reason: IMPORT_MESSAGES.domain });
        continue;
      }
      candidates.push({ row: r.line, name, email, domain, snapshot: snapshotFor(parsed.header, r.cells, { name, email, domain }) });
    }
  }
  bad.sort((a, b) => a.row - b.row);
  const fileHash = await sha256Hex(text);

  return runAction(db, ctx, {
    name: "evidence.import",
    idempotencyId: input.idempotencyId,
    input: { kind: input.kind, fileName: input.fileName },
    subject: input.kind,
    validate,
    run: async (tx) => {
      // Tier 1 (D580): is_suppressed() before anything is created from a row.
      const suppressed = await suppressedRows(tx, candidates);
      const keep = candidates.filter((c) => !suppressed.has(c.row));
      const skippedSuppressed = candidates.filter((c) => suppressed.has(c.row)).map((c) => ({ row: c.row, email: c.email }));

      const imp = await tx.query<{ id: string }>(
        `insert into founder_imports (workspace_id, kind, file_hash, rows_total, rows_imported, rows_bad, rows_suppressed, imported_at)
         values ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8::double precision / 1000.0)) returning id`,
        [ctx.ws, input.kind, fileHash, total, keep.length, bad.length, skippedSuppressed.length, input.nowMs],
      );
      const importId = imp.rows[0].id;

      const CHUNK = 2_000;
      for (let i = 0; i < keep.length; i += CHUNK) {
        const part = keep.slice(i, i + CHUNK);
        await tx.query(
          `insert into sources
             (workspace_id, url, host, publisher, kind, provenance, outcome, media_type, snapshot_text,
              content_hash, size_bytes, lang, truncated, fetched_at)
           select $1, $2 || t.row::text, $3, 'founder', 'founder_input', 'founder_input', 'ok', 'text/plain', t.snap,
                  'sha256-' || encode(sha256(convert_to(t.snap, 'UTF8')), 'hex'), octet_length(t.snap), null, false,
                  to_timestamp($6::double precision / 1000.0)
             from unnest($4::int[], $5::text[]) as t(row, snap)`,
          [ctx.ws, `${URL_PREFIX}${importId}/${input.kind}/row/`, FOUNDER_HOST, part.map((c) => c.row), part.map((c) => c.snapshot), input.nowMs],
        );
      }
      return { importId, imported: keep.length, bad, skippedSuppressed };
    },
  });
}

// ---------------------------------------------------------------------------------------
// Reading the evidence
// ---------------------------------------------------------------------------------------

export interface FounderEvidence {
  sourceId: string;
  source: "founder";
  kind: FounderImportKind;
  label: string;
}

const KIND_WORDS: Record<FounderImportKind, string> = { users: "users", waitlist: "waitlist", wins: "wins", losses: "losses" };

export async function listFounderEvidence(db: Db, ws: string, opts: { importId?: string } = {}): Promise<FounderEvidence[]> {
  const rows = await readFounderRows(db, ws, opts);
  return rows.map((r) => ({
    sourceId: r.sourceId,
    source: "founder" as const,
    kind: r.kind,
    label: `${neutralCell(r.name)} (${r.domain}), from your ${KIND_WORDS[r.kind]} list${r.note ? `: ${neutralCell(r.note)}` : ""}`,
  }));
}
