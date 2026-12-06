// AI-28: batch results must be matched by an opaque custom_id (never by order), and the id must
// match ^[A-Za-z0-9_-]{1,64}$ (a ":" or an over-64-char id fails at the API). matchBatchResults
// attaches each result to its own item through a map, even when the results are shuffled.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { makeCustomId, isValidCustomId, matchBatchResults } from "@/lib/ai/batch";

describe("AI-28 batch results matched by custom_id, not order", () => {
  it("the custom_id generator always matches ^[A-Za-z0-9_-]{1,64}$", () => {
    fc.assert(
      fc.property(fc.integer(), () => {
        const id = makeCustomId();
        return isValidCustomId(id);
      }),
      { numRuns: 500 },
    );
  });

  it("rejects ids with ':' or longer than 64 chars", () => {
    expect(isValidCustomId("acct:123")).toBe(false);
    expect(isValidCustomId("a".repeat(65))).toBe(false);
    expect(isValidCustomId("a".repeat(64))).toBe(true);
    expect(isValidCustomId("")).toBe(false);
  });

  it("shuffled results land on their own account, by custom_id", () => {
    const map = new Map<string, { account: string }>([
      ["id_a", { account: "acme" }],
      ["id_b", { account: "beta" }],
      ["id_c", { account: "gamma" }],
    ]);
    const shuffled = [
      { custom_id: "id_c", result: { type: "succeeded" as const } },
      { custom_id: "id_a", result: { type: "succeeded" as const } },
      { custom_id: "id_b", result: { type: "succeeded" as const } },
    ];
    const matched = matchBatchResults(shuffled, map);
    const byAccount = Object.fromEntries(matched.map((m) => [m.item.account, m.result.type]));
    expect(byAccount).toEqual({ acme: "succeeded", beta: "succeeded", gamma: "succeeded" });
    // Each result is attached to the account its own custom_id names.
    const acme = matched.find((m) => m.item.account === "acme");
    expect(acme!.customId).toBe("id_a");
  });
});
