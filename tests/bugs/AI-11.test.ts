// AI-11: every registered request shape stays under the strict-schema complexity limits
// (optional <= 20, anyOf <= 14) so extraction never 400s with "Schema is too complex".
import { describe, expect, it } from "vitest";
import { REQUEST_SHAPES, schemaComplexity, lintComplexity, MAX_OPTIONAL, MAX_ANYOF } from "@/lib/ai/schemas";

describe("AI-11 schema complexity stays within limits", () => {
  it("every real request shape is within optional<=20 and anyOf<=14", () => {
    expect(lintComplexity(REQUEST_SHAPES)).toEqual([]);
    for (const shape of REQUEST_SHAPES) {
      const c = schemaComplexity(shape.schema);
      expect(c.optional).toBeLessThanOrEqual(MAX_OPTIONAL);
      expect(c.anyOf).toBeLessThanOrEqual(MAX_ANYOF);
    }
  });

  it("flags a shape that exceeds the optional limit", () => {
    const properties: Record<string, unknown> = {};
    for (let i = 0; i < 21; i++) properties[`opt${i}`] = { type: "string" };
    const bad = [{ name: "bad", schema: { type: "object", properties, required: [] as string[] } }];
    expect(lintComplexity(bad).length).toBeGreaterThan(0);
  });
});
