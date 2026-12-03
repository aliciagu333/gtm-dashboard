import { describe, expect, it } from "vitest";
import { escapeCsvCell } from "@/lib/ui/csv";

// AI-37 (re-tested here): CSV formula injection. A cell beginning with = + - @ or a
// control char is prefixed with ' so a spreadsheet does not execute it.
describe("CSV formula-injection escape (AI-37)", () => {
  it("prefixes a formula cell with a single quote", () => {
    expect(escapeCsvCell("=HYPERLINK(\"http://x\")")).toBe("'=HYPERLINK(\"http://x\")");
    expect(escapeCsvCell("+1")).toBe("'+1");
    expect(escapeCsvCell("-1")).toBe("'-1");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell("\tx")).toBe("'\tx");
  });

  it("leaves a plain value unchanged", () => {
    expect(escapeCsvCell("Example Co.")).toBe("Example Co.");
    expect(escapeCsvCell("40 people")).toBe("40 people");
  });
});
