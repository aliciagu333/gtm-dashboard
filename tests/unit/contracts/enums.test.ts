// Contracts wave CT-W (D203): the shared enum lists equal DATA_MODEL.md §2 word for word.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ENUM_SOURCES, CANCELLABLE_STEP_STATUS, STEP_STATUS } from "@/lib/contracts/enums";

const dm = readFileSync("docs/spec/DATA_MODEL.md", "utf8");
const row = (name: string): string[] => {
  const m = new RegExp(`^\\| ${name}[^|]*\\| ([^|]+) \\|`, "m").exec(dm);
  if (!m) throw new Error(`DATA_MODEL.md has no ${name} row`);
  return m[1].replace(/\(.*?\)/g, "").split(",").map((s) => s.trim()).filter(Boolean);
};

describe("contract enums match DATA_MODEL §2", () => {
  for (const [name, values] of Object.entries(ENUM_SOURCES)) {
    it(name, () => expect([...values]).toEqual(row(name)));
  }
  it("cancellable steps are never sent or in flight", () => {
    for (const s of ["sent", "sending", "send_unknown", "marked_sent", "failed_not_sent", "cancelled"] as const) expect(CANCELLABLE_STEP_STATUS).not.toContain(s);
    for (const s of CANCELLABLE_STEP_STATUS) expect(STEP_STATUS).toContain(s);
  });
});
