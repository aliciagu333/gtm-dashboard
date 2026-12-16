// SEC-31 (BP-23 home): formula injection in exports opened in Google Sheets. Through the real
// workspace export: every dangerous prefix comes out with a leading ', every field is quoted, and
// reading the cell back (the shared writer's unescape) restores the original value.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { FRESH, memorySink, readZip } from "../support/data-rights";
import { seedSequence } from "../support/approval";
import { exportWorkspace } from "@/lib/rights/export";
import { unescapeCsvCell } from "@/lib/ui/csv";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

/** RFC 4180 reader (quoted fields, "" escapes) used only to read the export back. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '"') throw new Error(`unquoted field at ${i}`);
    let v = "";
    i++;
    for (;;) {
      if (i >= text.length) throw new Error("unterminated field");
      if (text[i] === '"' && text[i + 1] === '"') {
        v += '"';
        i += 2;
      } else if (text[i] === '"') {
        i++;
        break;
      } else v += text[i++];
    }
    row.push(v);
    if (text[i] === ",") i++;
    else {
      rows.push(row);
      row = [];
      if (text[i] === "\r") i++;
      if (text[i] === "\n") i++;
    }
  }
  return rows;
}

const PREFIXED = ["=cmd", "+cmd", "-cmd", "@cmd", "\tcmd", "\rcmd", "\ncmd", "＝cmd", "＋cmd", "－cmd", "＠cmd"];

describe("SEC-31 the export escapes and round-trips every dangerous prefix", () => {
  it("each cell starts with ' and reads back to the original value", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-31 "G cells with each dangerous prefix; W export; T the output cells start with `'` and round-trip import restores the original value."
    db = await openMemoryDb();
    const s = await seedSequence(db);
    for (const [i, v] of PREFIXED.entries()) await db.query("insert into accounts (workspace_id, domain_norm, status, name) values ($1, $2, 'universe', $3)", [s.ws, `p-${i}.example.com`, v]);
    const sink = memorySink();
    await exportWorkspace(db, { ws: s.ws, signIn: FRESH, mode: "stream", sink });
    const rows = readCsv(readZip(sink.bytes()).get("accounts.csv")!);
    const col = rows[0].indexOf("name");
    expect(col).toBeGreaterThanOrEqual(0);
    const names = rows.slice(1).map((r) => r[col]);
    for (const v of PREFIXED) {
      const cell = names.find((c) => unescapeCsvCell(c) === v);
      expect(cell, JSON.stringify(v)).toBeDefined();
      expect(cell!.startsWith("'")).toBe(true);
    }
  });
});
