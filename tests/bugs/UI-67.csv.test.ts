import { describe, expect, it } from "vitest";
import { csvField, escapeCsvCell, writeCsv } from "@/lib/ui/csv";

// UI-67 (re-tested at BP-05b on the shared CSV writer, D171): an account named `=1+1` (or a
// scraped `=HYPERLINK(...)`) must not execute when an export opens in a spreadsheet. Accounts
// has no export until BP-23, so the writer every export must use is tested here.
describe("UI-67 CSV export formula injection", () => {
  it("an account named =1+1 exports as the text '=1+1", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-67 "Given an account named `=1+1`, when exported, then the cell text is `'=1+1`"
    expect(escapeCsvCell("=1+1")).toBe("'=1+1");
    expect(csvField("=1+1")).toBe(`"'=1+1"`);
  });

  it("a scraped =HYPERLINK name is neutralized; full-width ＝ too", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-67 "For cells beginning with = + - @ \t \r (and full-width variants), prefix '"
    const evil = '=HYPERLINK("http://evil.example","Click")';
    expect(writeCsv([[evil]])).toBe(`"'=HYPERLINK(""http://evil.example"",""Click"")"\r\n`);
    expect(escapeCsvCell("＝HYPERLINK(1)")).toBe("'＝HYPERLINK(1)");
    expect(escapeCsvCell("＠SUM(A1)")).toBe("'＠SUM(A1)");
  });

  it("the Accounts screen offers no download path of its own (D171)", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md bug_guards "this screen offers no other download path (D171)"
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const path = await import("node:path");
    const roots = ["src/app/accounts", "src/components/accounts"];
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f)) files.push(p);
      }
    };
    for (const r of roots) walk(r); // both exist once BP-05b builds the screen
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/\bdownload=|createObjectURL|text\/csv|\.csv["'`]/);
    }
  });
});
