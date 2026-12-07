// SEC-32 (home BP-05a, browser-first rewrite D170): an oversized or malformed CSV is refused
// with a plain reason or imported with every rejected row listed; never a crash, never a live
// formula. (The "no main-thread task over 200 ms" half is the STEP0.import.csv e2e.)
import { describe, it, expect } from "vitest";
import { parseCsv, CSV_LIMITS } from "@/lib/import/csv";
import { blob, bytes } from "../support/csv-fixtures";

describe("SEC-32 oversized and malformed CSV", () => {
  it("the limits are set in code and allow at least the 50,000 rows step 0 imports", () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-32 "Size and row limits set in code (our estimate, at least the 50,000 rows BP-05a imports)"
    expect(CSV_LIMITS.maxRows).toBeGreaterThanOrEqual(50_000);
    expect(CSV_LIMITS.maxBytes).toBeGreaterThan(0);
    expect(CSV_LIMITS.maxCellChars).toBeGreaterThan(0);
  });

  it("a 10 MB file with malformed quotes and a 1 MB cell: refused with a plain reason, or imported with every bad row listed", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-32 proof test
    const lines: string[] = ["name,domain"];
    lines.push(`"${"A".repeat(1_000_000)}",big.example`);
    lines.push('"Unclosed quote,broken.example');
    // D363: a running length (re-joining the array each pass took minutes before parseCsv ran).
    let size = lines.join("\n").length;
    while (size < 10_000_000) {
      const line = `Company ${lines.length},c${lines.length}.example`;
      lines.push(line);
      size += line.length + 1;
    }
    const r = await parseCsv(blob(bytes(lines.join("\n"))));
    if (r.refused) {
      expect(r.reason.trim().length).toBeGreaterThan(0);
      expect(r.reason).not.toMatch(/Error:|at \w+ \(|stack/i);
    } else {
      expect(r.rejected.length).toBeGreaterThanOrEqual(1);
      for (const x of r.rejected) expect(x.reason.trim().length).toBeGreaterThan(0);
      expect(r.rows.some((row) => (row.name ?? "").length >= 1_000_000)).toBe(false);
    }
  });

  it("a file over the byte limit is refused before it is parsed", async () => {
    const big = blob(bytes("name,domain\n", "x".repeat(CSV_LIMITS.maxBytes + 1)));
    const r = await parseCsv(big);
    expect(r.refused).toBe(true);
    if (r.refused) expect(r.reason).toMatch(/too large|limit|MB/i);
  });
});
