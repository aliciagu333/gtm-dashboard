// CC-24: migrations are append-only; editing an already-applied migration (its
// recorded hash no longer matches) must be caught.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { checkMigrationsAppendOnly } from "../../tooling/checks/migrations.mjs";
import { fixture } from "../support/helpers";

describe("CC-24 migrations append-only", () => {
  it("flags a migration whose contents changed after being recorded", () => {
    const r = checkMigrationsAppendOnly({
      dir: fixture("migrations"),
      manifestPath: fixture("migrations", "manifest.json"),
    });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/0001_init\.sql/);
  });

  it("passes when the recorded hash matches the file", () => {
    const body = readFileSync(fixture("migrations", "0001_init.sql"), "utf8");
    const hash = createHash("sha256").update(body).digest("hex");
    const r = checkMigrationsAppendOnly({
      dir: fixture("migrations"),
      manifest: { "0001_init.sql": hash },
    });
    expect(r.ok).toBe(true);
  });
});
