// AI-29: batch partial outcomes must be handled per-request, never left pending. Given a result
// set with all four outcome kinds, succeeded items are stored, expired and server-errored items
// are re-queued, invalid-request items are flagged, and nothing from the known set stays pending.
import { describe, expect, it } from "vitest";
import { reconcileBatch } from "@/lib/ai/batch";

describe("AI-29 batch partial outcomes", () => {
  it("sorts succeeded / re-queue / invalid and leaves nothing pending", () => {
    const known = ["ok1", "exp1", "srv1", "bad1", "can1"];
    const results = [
      { custom_id: "ok1", result: { type: "succeeded" as const } },
      { custom_id: "exp1", result: { type: "expired" as const } },
      { custom_id: "srv1", result: { type: "errored" as const, error: { type: "api_error" } } },
      { custom_id: "bad1", result: { type: "errored" as const, error: { type: "invalid_request_error" } } },
      { custom_id: "can1", result: { type: "canceled" as const } },
    ];
    const r = reconcileBatch(results, known);
    expect(r.stored).toEqual(["ok1"]);
    expect(r.requeue.sort()).toEqual(["can1", "exp1", "srv1"]);
    expect(r.flaggedInvalid).toEqual(["bad1"]);
    expect(r.pending).toEqual([]);
  });

  it("a known id with no result is reported as pending (never silently lost)", () => {
    const r = reconcileBatch([{ custom_id: "ok1", result: { type: "succeeded" as const } }], ["ok1", "missing1"]);
    expect(r.stored).toEqual(["ok1"]);
    expect(r.pending).toEqual(["missing1"]);
  });
});
