// JOB-06: a delayed run must not execute new code against an old/unknown payload shape.
// parsePayload version-switches; an unknown version fails safe (no side effect).
import { describe, expect, it } from "vitest";
import { parsePayload, CURRENT_JOB_SCHEMA_VERSION } from "@/lib/jobs/queue";

describe("JOB-06 payload is parsed by version and fails safe", () => {
  it("parses the current schema version", () => {
    const r = parsePayload({ schemaVersion: CURRENT_JOB_SCHEMA_VERSION, accountId: "a" });
    expect(r.ok).toBe(true);
  });

  it("fails safe on an unknown (newer) schema version", () => {
    const r = parsePayload({ schemaVersion: 999, accountId: "a" });
    expect(r.ok).toBe(false);
  });

  it("fails safe when schemaVersion is missing", () => {
    const r = parsePayload({ accountId: "a" } as unknown as { schemaVersion: number });
    expect(r.ok).toBe(false);
  });
});
