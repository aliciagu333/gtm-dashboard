// DB-96 (home BP-05a): CSV import handles BOM, delimiters, quotes and newlines in fields, and
// keeps formulas as inert text.
import { describe, it, expect } from "vitest";
import { parseCsv } from "@/lib/import/csv";
import { blob, euCsv } from "../support/csv-fixtures";

describe("DB-96 CSV import edge cases parse correctly", () => {
  it("a fixture with BOM, semicolons, quotes and newlines in fields parses to the expected rows", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-96 "Given a fixture with BOM/semicolon/quotes/newlines in fields, Then parsed correctly"
    const r = await parseCsv(blob(euCsv()));
    expect(r.refused).toBe(false);
    if (r.refused) return;
    expect(r.header).toEqual(["name", "domain", "note"]);
    expect(r.rows).toEqual([
      { name: "Acme", domain: "acme.example", note: "line one\r\nline two" },
      { name: '=HYPERLINK("http://x.example","click")', domain: "formula.example", note: "x" },
      { name: "Zero Co", domain: "zero.example", note: "00123" },
    ]);
    expect(r.rejected).toEqual([]);
  });
});
