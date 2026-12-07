// UI-68 (home BP-05a): the CSV fixture suite (BOM, cp1252, UTF-16, ';', CRLF in quotes,
// duplicate headers, leading zeros, 50k rows) imports with the expected counts.
import { describe, it, expect } from "vitest";
import { parseCsv } from "@/lib/import/csv";
import { BOM, bigCsv, blob, bytes, cp1252Csv, euCsv, utf16leCsv } from "../support/csv-fixtures";

describe("UI-68 CSV fixture suite", () => {
  it("BOM: the first header is 'name', not '\\uFEFFname'", async () => {
    const r = await parseCsv(blob(bytes(BOM, "name,domain\nAcme,acme.example\n")));
    expect(!r.refused && r.header[0]).toBe("name");
  });

  it("cp1252 (Excel on Windows): 'Müller GmbH' is read correctly", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-68 "Excel Windows-1252"
    const r = await parseCsv(blob(cp1252Csv()));
    expect(!r.refused && r.rows[0].name).toBe("Müller GmbH");
  });

  it("UTF-16 LE with BOM is decoded", async () => {
    const r = await parseCsv(blob(utf16leCsv("name,domain\r\nÅsa AB,asa.example\r\n")));
    expect(!r.refused && r.rows[0]).toEqual({ name: "Åsa AB", domain: "asa.example" });
  });

  it("';' delimiter, CRLF inside quotes and leading zeros (no dynamic typing)", async () => {
    const r = await parseCsv(blob(euCsv()));
    expect(r.refused).toBe(false);
    if (r.refused) return;
    expect(r.delimiter).toBe(";");
    expect(r.rows).toHaveLength(3);
    expect(r.rows[2].note).toBe("00123");
  });

  it("duplicate headers are reported, never silently overwritten", async () => {
    const r = await parseCsv(blob(bytes("name,domain,name\nAcme,acme.example,Other\n")));
    if (r.refused) {
      expect(r.reason).toMatch(/duplicate|twice|same column/i);
    } else {
      // Kept apart, not overwritten: both values survive under distinct column names.
      expect(new Set(r.header).size).toBe(r.header.length);
      expect(Object.values(r.rows[0])).toEqual(expect.arrayContaining(["Acme", "Other"]));
    }
  });

  it("50,000 rows: every row accounted for (accepted + rejected = total)", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-68 "Fixture suite (BOM, cp1252, ;, CRLF-in-quotes, 50k) all import with the expected counts"
    const r = await parseCsv(blob(bigCsv(50_000)));
    expect(r.refused).toBe(false);
    if (r.refused) return;
    expect(r.rows.length).toBe(49_995);
    expect(r.rejected.length).toBe(5);
  });
});
