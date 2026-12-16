// CC-11 re-test for BP-12a (home BP-02): the daily-limit field is wired: SEND.cap.lower is in the
// registry and an e2e test tagged with it checks the database.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

describe("CC-11 BP-12a controls are wired and tested", () => {
  it("SEND.cap.lower is registered and has an e2e test that reads the database", () => {
    const reg = readFileSync(path.join(ROOT, "tests", "contracts", "registry.json"), "utf8");
    expect(reg).toContain("SEND.cap.lower");
    const dir = path.join(ROOT, "tests", "e2e");
    const hits = readdirSync(dir)
      .filter((f) => f.endsWith(".spec.ts"))
      .map((f) => readFileSync(path.join(dir, f), "utf8"))
      .filter((s) => s.includes("@ctl:SEND.cap.lower"));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((s) => s.includes("dbQuery"))).toBe(true);
  });
});
