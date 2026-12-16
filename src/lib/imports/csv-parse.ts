// BP-25 (F-S2-14, D586): the founder CSV parser, pure and with no imports, so the same source runs
// in the page and, type-stripped by tooling/copy-db-worker.mjs, in the CSV Web Worker
// (/db/csv-worker.js) that keeps a 50,000-row parse off the main thread. Keep this file free of
// imports and of TypeScript-only runtime syntax (enums, namespaces, parameter properties).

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

export const QUOTE_MESSAGE = "A quote mark in this row isn't closed properly, so its values may be split wrongly.";

/** The shape a worker's answer must have before the import uses it. */
export function isParsedFounderCsv(x: unknown): x is ParsedFounderCsv {
  const p = x as ParsedFounderCsv;
  return (
    !!p &&
    Array.isArray(p.header) &&
    p.header.every((h) => typeof h === "string") &&
    Array.isArray(p.rows) &&
    p.rows.every((r) => !!r && Number.isInteger(r.line) && !!r.cells && typeof r.cells === "object" && Object.values(r.cells).every((v) => typeof v === "string")) &&
    Array.isArray(p.bad) &&
    p.bad.every((b) => !!b && Number.isInteger(b.row) && typeof b.reason === "string")
  );
}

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
      bad.push({ row: line, reason: QUOTE_MESSAGE });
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
