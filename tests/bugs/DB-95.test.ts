// DB-95: CSV formula injection in exports. One cell util (the shared writer, src/lib/ui/csv.ts,
// D171): a cell whose first character after leading whitespace is = + - @ tab CR LF or a
// full-width ＝ ＋ － ＠ gets a leading ', every field is quoted, internal quotes doubled; every
// export goes through it, and the JSON export keeps raw values.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { csvField } from "@/lib/ui/csv";

const DANGER = ["=", "+", "-", "@", "\t", "\r", "\n", "＝", "＋", "－", "＠"];

describe("DB-95 every exported cell is neutralized", () => {
  it("property: any value starting with a dangerous character (after leading spaces) is quoted and prefixed with '", () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-95 "Given a value `=HYPERLINK(\"x\")` and `\t=1+1` and `＝1+1`, When exported, Then the cell text starts with `'` (property test over the dangerous set)."
    fc.assert(
      fc.property(fc.constantFrom(...DANGER), fc.string({ maxLength: 40 }), fc.constantFrom("", " ", "  "), (d, rest, lead) => {
        fc.pre(lead === "" || !/\s/.test(d)); // tab, CR and LF are themselves leading whitespace
        const field = csvField(`${lead}${d}${rest}`);
        expect(field.startsWith("\"'")).toBe(true);
        expect(field.endsWith('"')).toBe(true);
        expect(field.slice(1, -1).replace(/""/g, "")).not.toContain('"');
      }),
      { numRuns: 400, seed: 2026 },
    );
    for (const v of ['=HYPERLINK("x")', "\t=1+1", "＝1+1"]) expect(csvField(v).startsWith("\"'")).toBe(true);
  });

  it("plain values are quoted and left unchanged", () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-95 "Quote all fields, double internal quotes."
    expect(csvField("Acme Invoices")).toBe('"Acme Invoices"');
    expect(csvField('Say "hi"')).toBe('"Say ""hi"""');
  });

  it("the data-rights code writes CSV only through the shared writer", () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-95 "Apply to every export."
    const dir = path.join(ROOT, "src", "lib", "rights");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    const csvMakers = files.filter((f) => /\.csv\b|text\/csv/.test(readFileSync(path.join(dir, f), "utf8")));
    expect(csvMakers.length).toBeGreaterThan(0);
    for (const f of csvMakers) expect(readFileSync(path.join(dir, f), "utf8"), f).toMatch(/from ["']@\/lib\/ui\/csv["']/);
  });
});
