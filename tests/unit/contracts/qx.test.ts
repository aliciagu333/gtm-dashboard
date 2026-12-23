// CT-1/qx (D184): the fake passes the contract's conformance suite, and the field sets are
// AGENTS §1's. BP-03c adds qx.real.test.ts running the same suite against its real QX.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { QX_FIELD_SETS } from "@/lib/contracts/qx";
import { createFakeQuarantine, qxConformance } from "../../support/contracts/qx";

qxConformance("in-memory fake", async (replies) => createFakeQuarantine(replies));

describe("CT-1 qx field sets match AGENTS §1 (D161)", () => {
  it("every input kind's allowed fields are exactly the ones in the AGENTS §1 table", () => {
    const agents = readFileSync("docs/spec/AGENTS.md", "utf8");
    const rows = agents.split("\n").map((l) => l.trim()).filter((l) => /^\| (press|job_board|filing|registry|github|web_page|reply|meeting_notes|company_profile)\b/.test(l));
    const fromDoc: Record<string, string[]> = {};
    for (const row of rows) {
      const cells = row.split("|").map((c) => c.trim());
      const kind = cells[1].split(" ")[0];
      // "event_type (funding · launch · …), event_date" → field names only
      fromDoc[kind] = cells[3].replace(/\([^)]*\)/g, "").split(",").map((f) => f.trim()).filter(Boolean);
    }
    expect(Object.keys(fromDoc).sort()).toEqual(Object.keys(QX_FIELD_SETS).sort());
    for (const [kind, fields] of Object.entries(QX_FIELD_SETS)) expect({ kind, fields: [...fields] }).toEqual({ kind, fields: fromDoc[kind] });
  });
});
