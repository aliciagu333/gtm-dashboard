// DB-101 re-test (home BP-13b) for BP-09b: a rollback must never lose opt-outs. A Pages
// rollback swaps static files only; founders' data (and their suppression list) stays in their
// browser. An older build that meets a newer database goes read-only instead of writing to it,
// so nothing recorded by the newer build is overwritten.
import { describe, expect, it } from "vitest";
import { rollback } from "../../tooling/ops/rollback.mjs";
import { fakePagesApi } from "../support/ops";
import { shouldGoReadOnly } from "@/lib/app/version";

describe("DB-101 rollback keeps every opt-out", () => {
  it("the rollback only switches deployments: list + rollback, nothing else", async () => {
    const api = fakePagesApi([
      { id: "new", created_on: "2026-12-10T00:00:00Z", environment: "production", latest_stage: { name: "deploy", status: "success" }, is_current: true },
      { id: "old", created_on: "2026-12-09T00:00:00Z", environment: "production", latest_stage: { name: "deploy", status: "success" } },
    ]);
    await rollback({ project: "gtm-dashboard", api });
    expect(api.calls).toEqual(["list gtm-dashboard", "rollback gtm-dashboard old"]);
  });

  it("an older build opened against a newer database goes read-only", () => {
    expect(shouldGoReadOnly(5, 6)).toBe(true);
  });
});
