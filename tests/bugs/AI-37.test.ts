import { describe, expect, it } from "vitest";
import { escapeCsvCell } from "@/lib/ui/csv";

// AI-37 (re-tested at BP-02): CSV formula injection — a value starting with = (or
// + - @ or a control char) is prefixed with a single quote on export.
describe("AI-37 CSV formula injection escape", () => {
  it("prefixes formula-leading cells and leaves plain cells", () => {
    expect(escapeCsvCell("=1+1").startsWith("'=")).toBe(true);
    expect(escapeCsvCell("@x").startsWith("'@")).toBe(true);
    expect(escapeCsvCell("Normal value")).toBe("Normal value");
  });
});
