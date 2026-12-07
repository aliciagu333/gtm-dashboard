/**
 * Step-0 CSV import parser (DB-96, SEC-32, UI-68). Reads a file as a stream of chunks (never
 * the whole file as one string), detects the text encoding (UTF-8 with or without BOM, UTF-16
 * LE/BE with BOM, Windows-1252 when the bytes are not valid UTF-8) and the delimiter (`,` `;`
 * tab), and handles quoted fields with line breaks and doubled quotes. Every value stays a
 * string exactly as written: no number guessing (leading zeros kept) and formula text is kept
 * as inert text (it is neutralised on export, see src/lib/ui/csv.ts). Duplicate column names
 * are kept apart, never overwritten. Every row that can't be used is listed with its line
 * number and a plain reason; a file over the limits is refused with a plain reason.
 */

export interface CsvLimits {
  /** Largest file accepted, in bytes. */
  maxBytes: number;
  /** Most data rows (not counting the header) in one file. */
  maxRows: number;
  /** Longest single value, in characters (Excel's own cell limit). */
  maxCellChars: number;
  /** Most columns in the header. */
  maxColumns: number;
}

/** Our estimate (SEC-32): comfortably above the 50,000 rows step 0 imports. */
export const CSV_LIMITS: Readonly<CsvLimits> = Object.freeze({
  maxBytes: 20 * 1024 * 1024,
  maxRows: 100_000,
  maxCellChars: 32_767,
  maxColumns: 200,
});

export interface CsvOptions extends Partial<CsvLimits> {
  /**
   * Columns that must have a value for a row to be accepted. Defaults to whichever of
   * "name" and "domain" the header has. Names are matched case-insensitively.
   */
  required?: readonly string[];
}

export type CsvEncoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
export type CsvDelimiter = "," | ";" | "\t";

export interface CsvRejectedRow {
  /** The line in the file where the row starts (the header is line 1). */
  line: number;
  reason: string;
}

export type CsvParseResult =
  | { refused: true; reason: string }
  | {
      refused: false;
      encoding: CsvEncoding;
      delimiter: CsvDelimiter;
      header: string[];
      rows: Record<string, string>[];
      rejected: CsvRejectedRow[];
      /** Data rows read (accepted + rejected); blank lines are not rows. */
      total: number;
      /** Plain notes about the file as a whole (for example, a renamed duplicate column). */
      warnings: string[];
    };

const UNREADABLE = "This file couldn't be read. Save it as a CSV file (UTF-8) and try again.";
const MIXED_ENCODING =
  "This file mixes text encodings, so some letters would come out wrong. Save it as a CSV file (UTF-8) and try again.";
const HEAD_SCAN_CHARS = 65_536;

const fmt = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const mb = (bytes: number): string => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

class Refusal {
  readonly reason: string;
  constructor(reason: string) {
    this.reason = reason;
  }
}
/** UTF-8 decoding failed after non-ASCII text was already read: start again as Windows-1252. */
class RestartAs1252 {}

function isBlob(source: Blob | ReadableStream<Uint8Array>): source is Blob {
  return typeof (source as Blob).size === "number" && typeof (source as Blob).stream === "function";
}

/** Parse a CSV file or byte stream into string rows. Never throws; refuses with a plain reason. */
export async function parseCsv(source: Blob | ReadableStream<Uint8Array>, options: CsvOptions = {}): Promise<CsvParseResult> {
  const limits: CsvLimits = {
    maxBytes: options.maxBytes ?? CSV_LIMITS.maxBytes,
    maxRows: options.maxRows ?? CSV_LIMITS.maxRows,
    maxCellChars: options.maxCellChars ?? CSV_LIMITS.maxCellChars,
    maxColumns: options.maxColumns ?? CSV_LIMITS.maxColumns,
  };
  try {
    if (isBlob(source)) {
      if (source.size > limits.maxBytes) {
        return { refused: true, reason: `This file is too large (${mb(source.size)}). The limit is ${mb(limits.maxBytes)}; split it into smaller files.` };
      }
      const first = await run(source.stream(), limits, options.required, null);
      if (!(first instanceof RestartAs1252)) return first;
      const second = await run(source.stream(), limits, options.required, "windows-1252");
      return second instanceof RestartAs1252 ? { refused: true, reason: UNREADABLE } : second;
    }
    const result = await run(source, limits, options.required, null);
    return result instanceof RestartAs1252 ? { refused: true, reason: MIXED_ENCODING } : result;
  } catch (e) {
    return { refused: true, reason: e instanceof Refusal ? e.reason : UNREADABLE };
  }
}

/** Turns byte chunks into text, picking the encoding from the first bytes. */
class Decoder {
  encoding: CsvEncoding | null;
  private decoder: TextDecoder | null = null;
  private fallbackPossible = false;
  private sawNonAscii = false;
  private head = new Uint8Array(0);

  constructor(forced: CsvEncoding | null) {
    this.encoding = forced;
    if (forced) this.decoder = new TextDecoder(forced);
  }

  /** Text for this chunk (may be ""), or RestartAs1252. */
  push(chunk: Uint8Array): string | RestartAs1252 {
    if (!this.decoder) {
      const joined = new Uint8Array(this.head.length + chunk.length);
      joined.set(this.head);
      joined.set(chunk, this.head.length);
      if (joined.length < 3) {
        this.head = joined;
        return "";
      }
      this.head = new Uint8Array(0);
      this.choose(joined);
      return this.decode(joined, true);
    }
    return this.decode(chunk, true);
  }

  end(): string | RestartAs1252 {
    if (!this.decoder) {
      this.choose(this.head);
      const text = this.decode(this.head, true);
      if (text instanceof RestartAs1252) return text;
      const rest = this.decode(new Uint8Array(0), false);
      return rest instanceof RestartAs1252 ? rest : text + rest;
    }
    return this.decode(new Uint8Array(0), false);
  }

  private choose(b: Uint8Array): void {
    if (b[0] === 0xff && b[1] === 0xfe) this.encoding = "utf-16le";
    else if (b[0] === 0xfe && b[1] === 0xff) this.encoding = "utf-16be";
    else if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) this.encoding = "utf-8";
    else {
      // No byte-order mark: UTF-8 if the bytes are valid UTF-8, else Excel's Windows-1252.
      this.encoding = "utf-8";
      this.fallbackPossible = true;
    }
    this.decoder = new TextDecoder(this.encoding, { fatal: this.fallbackPossible });
  }

  private decode(b: Uint8Array, stream: boolean): string | RestartAs1252 {
    const decoder = this.decoder as TextDecoder;
    if (!this.fallbackPossible) return decoder.decode(b, { stream });
    try {
      const text = decoder.decode(b, { stream });
      if (!this.sawNonAscii) this.sawNonAscii = hasNonAscii(b);
      return text;
    } catch {
      this.fallbackPossible = false;
      this.encoding = "windows-1252";
      this.decoder = new TextDecoder("windows-1252");
      // Everything before this chunk was plain ASCII, which reads the same in both encodings.
      if (this.sawNonAscii) return new RestartAs1252();
      return this.decoder.decode(b, { stream });
    }
  }
}

function hasNonAscii(b: Uint8Array): boolean {
  for (let i = 0; i < b.length; i++) if (b[i] > 0x7f) return true;
  return false;
}

/** The delimiter used most often (outside quotes) in the first line; `,` when unsure. */
function detectDelimiter(head: string): CsvDelimiter {
  let comma = 0;
  let semi = 0;
  let tab = 0;
  let inQuote = false;
  for (let i = 0; i < head.length; i++) {
    const c = head.charCodeAt(i);
    if (c === 34) inQuote = !inQuote;
    else if (inQuote) continue;
    else if (c === 10 || c === 13) break;
    else if (c === 44) comma++;
    else if (c === 59) semi++;
    else if (c === 9) tab++;
  }
  if (semi > comma && semi >= tab) return ";";
  if (tab > comma && tab > semi) return "\t";
  return ",";
}

/** True once the text holds a line break outside quotes (the whole first line is known). */
function hasFirstLine(text: string): boolean {
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 34) inQuote = !inQuote;
    else if (!inQuote && (c === 10 || c === 13)) return true;
  }
  return false;
}

interface RawRecord {
  fields: string[];
  line: number;
  problem: string | null;
}

const State = { FieldStart: 0, Unquoted: 1, Quoted: 2, QuoteInQuoted: 3, AfterCr: 4 } as const;
type State = (typeof State)[keyof typeof State];

/** A streaming CSV state machine: feed text pieces, get whole records back through `emit`. */
class CsvTokenizer {
  private state: State = State.FieldStart;
  private field = "";
  private fieldLong = false;
  private fields: string[] = [];
  private problem: string | null = null;
  private line = 1;
  private recordLine = 1;
  private readonly delim: number;
  private readonly maxCellChars: number;
  private readonly emit: (r: RawRecord) => void;

  constructor(delimiter: CsvDelimiter, maxCellChars: number, emit: (r: RawRecord) => void) {
    this.delim = delimiter.charCodeAt(0);
    this.maxCellChars = maxCellChars;
    this.emit = emit;
  }

  feed(text: string): void {
    const n = text.length;
    let i = 0;
    while (i < n) {
      switch (this.state) {
        case State.FieldStart: {
          if (text.charCodeAt(i) === 34) {
            this.state = State.Quoted;
            i++;
          } else this.state = State.Unquoted;
          break;
        }
        case State.Unquoted: {
          let j = i;
          let c = 0;
          while (j < n) {
            c = text.charCodeAt(j);
            if (c === this.delim || c === 10 || c === 13) break;
            j++;
          }
          this.append(text, i, j);
          if (j === n) return;
          i = j + 1;
          this.endOfField(c);
          break;
        }
        case State.Quoted: {
          const j = text.indexOf('"', i);
          const end = j < 0 ? n : j;
          for (let k = text.indexOf("\n", i); k >= 0 && k < end; k = text.indexOf("\n", k + 1)) this.line++;
          this.append(text, i, end);
          if (j < 0) return;
          this.state = State.QuoteInQuoted;
          i = j + 1;
          break;
        }
        case State.QuoteInQuoted: {
          const c = text.charCodeAt(i);
          if (c === 34) {
            this.append('"', 0, 1);
            this.state = State.Quoted;
            i++;
          } else if (c === this.delim || c === 10 || c === 13) {
            i++;
            this.endOfField(c);
          } else {
            // A closing quote followed by more text: keep the text, but report the row.
            this.problem ??= "A quote mark in this row isn't closed properly, so its values may be split wrongly.";
            this.state = State.Unquoted;
          }
          break;
        }
        case State.AfterCr: {
          if (text.charCodeAt(i) === 10) i++;
          this.state = State.FieldStart;
          break;
        }
      }
    }
  }

  finish(): void {
    if (this.state === State.Quoted) {
      this.problem ??= "A quote mark opened on this line is never closed, so the rest of the file was read as one value.";
      this.endField();
      this.endRecord();
    } else if (this.state === State.QuoteInQuoted || this.state === State.Unquoted) {
      this.endField();
      this.endRecord();
    } else if (this.state === State.FieldStart && this.fields.length > 0) {
      this.endField();
      this.endRecord();
    }
  }

  private append(text: string, from: number, to: number): void {
    if (this.fieldLong || to <= from) return;
    if (this.field.length + (to - from) > this.maxCellChars) {
      this.fieldLong = true;
      this.field = "";
      return;
    }
    this.field += text.slice(from, to);
  }

  /** Called after a delimiter, CR or LF that ends the current field. */
  private endOfField(c: number): void {
    this.endField();
    if (c === this.delim) {
      this.state = State.FieldStart;
      return;
    }
    this.line++;
    this.endRecord();
    this.state = c === 13 ? State.AfterCr : State.FieldStart;
  }

  private endField(): void {
    if (this.fieldLong) this.problem ??= `A value in this row is longer than ${fmt(this.maxCellChars)} characters.`;
    this.fields.push(this.field);
    this.field = "";
    this.fieldLong = false;
  }

  private endRecord(): void {
    const blank = this.fields.length === 1 && this.fields[0] === "" && this.problem === null;
    if (!blank) this.emit({ fields: this.fields, line: this.recordLine, problem: this.problem });
    this.fields = [];
    this.problem = null;
    this.recordLine = this.line;
  }
}

/** Column names: trimmed, never empty, never the same twice (a repeat gets " (2)", " (3)"…). */
function makeHeader(raw: string[], warnings: string[]): string[] {
  const used = new Set<string>();
  return raw.map((value, idx) => {
    let name = value.trim();
    if (name === "") name = `column ${idx + 1}`;
    if (used.has(name)) {
      const original = name;
      let k = 2;
      while (used.has(`${original} (${k})`)) k++;
      name = `${original} (${k})`;
      warnings.push(`The column name "${original}" appears more than once; the repeat is kept as "${name}".`);
    }
    used.add(name);
    return name;
  });
}

async function run(
  stream: ReadableStream<Uint8Array>,
  limits: CsvLimits,
  required: readonly string[] | undefined,
  forced: CsvEncoding | null,
): Promise<CsvParseResult | RestartAs1252> {
  const decoder = new Decoder(forced);
  const warnings: string[] = [];
  const rows: Record<string, string>[] = [];
  const rejected: CsvRejectedRow[] = [];
  let header: string[] | null = null;
  let requiredIdx: number[] = [];
  let total = 0;
  let delimiter: CsvDelimiter | null = null;
  let tokenizer: CsvTokenizer | null = null;
  let pending = "";
  let bytes = 0;

  const onRecord = (r: RawRecord): void => {
    if (header === null) {
      if (r.problem) throw new Refusal(`The first line (the column names) couldn't be read: ${r.problem}`);
      if (r.fields.length > limits.maxColumns) {
        throw new Refusal(`This file has ${fmt(r.fields.length)} columns. The limit is ${fmt(limits.maxColumns)}.`);
      }
      header = makeHeader(r.fields, warnings);
      const want = (required ?? ["name", "domain"]).map((s) => s.trim().toLowerCase());
      requiredIdx = header.map((h, i) => (want.includes(h.toLowerCase()) ? i : -1)).filter((i) => i >= 0);
      if (required) {
        const lower = header.map((h) => h.toLowerCase());
        const missing = want.filter((w) => !lower.includes(w));
        if (missing.length > 0) throw new Refusal(`The file needs a column named ${missing.map((m) => `"${m}"`).join(" and ")}.`);
      }
      return;
    }
    total++;
    if (total > limits.maxRows) {
      throw new Refusal(`This file has more than ${fmt(limits.maxRows)} rows. Split it into smaller files and import them one at a time.`);
    }
    const cols = header;
    if (r.problem) {
      rejected.push({ line: r.line, reason: r.problem });
      return;
    }
    if (r.fields.length > cols.length && r.fields.slice(cols.length).some((v) => v !== "")) {
      rejected.push({ line: r.line, reason: `This row has ${fmt(r.fields.length)} values but the file has ${fmt(cols.length)} columns.` });
      return;
    }
    const empty = requiredIdx.filter((i) => (r.fields[i] ?? "").trim() === "");
    if (empty.length > 0) {
      rejected.push({ line: r.line, reason: `This row has no ${empty.map((i) => `"${cols[i]}"`).join(" or ")}.` });
      return;
    }
    rows.push(Object.fromEntries(cols.map((h, i) => [h, r.fields[i] ?? ""])));
  };

  const take = (text: string, final: boolean): void => {
    if (tokenizer) {
      tokenizer.feed(text);
      return;
    }
    pending += text;
    if (!final && pending.length < HEAD_SCAN_CHARS && !hasFirstLine(pending)) return;
    if (pending.includes("\u0000")) throw new Refusal("This doesn't look like a CSV text file. Save it as a CSV file (UTF-8) and try again.");
    delimiter = detectDelimiter(pending);
    tokenizer = new CsvTokenizer(delimiter, limits.maxCellChars, onRecord);
    const head = pending;
    pending = "";
    tokenizer.feed(head);
  };

  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limits.maxBytes) {
        throw new Refusal(`This file is too large (over ${mb(limits.maxBytes)}). Split it into smaller files.`);
      }
      const text = decoder.push(value);
      if (text instanceof RestartAs1252) return text;
      take(text, false);
    }
    const rest = decoder.end();
    if (rest instanceof RestartAs1252) return rest;
    take(rest, true);
  } catch (e) {
    await reader.cancel().catch(() => undefined);
    throw e;
  } finally {
    reader.releaseLock();
  }
  (tokenizer as CsvTokenizer | null)?.finish();

  if (header === null || delimiter === null) return { refused: true, reason: "This file is empty." };
  return { refused: false, encoding: decoder.encoding ?? "utf-8", delimiter, header, rows, rejected, total, warnings };
}
