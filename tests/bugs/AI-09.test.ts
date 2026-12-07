// AI-09 (home BP-05a): model schemas use arrays of {key, value}, never map objects; the
// researcher's criteria output must have exactly 10 entries.
import { describe, it, expect } from "vitest";
import { REQUEST_SHAPES, type JSONSchema } from "@/lib/ai/schemas";
import { JudgeOutputSchema } from "@/lib/research/schemas";

function objectsWithoutProperties(node: unknown, path: string, out: string[]): string[] {
  if (!node || typeof node !== "object") return out;
  const n = node as JSONSchema;
  const types = Array.isArray(n.type) ? n.type : [n.type];
  if (types.includes("object") && (!n.properties || Object.keys(n.properties).length === 0)) out.push(path);
  if (n.additionalProperties !== undefined && n.additionalProperties !== false) out.push(`${path} (additionalProperties map)`);
  for (const [k, v] of Object.entries(n.properties ?? {})) objectsWithoutProperties(v, `${path}.${k}`, out);
  if (n.items) objectsWithoutProperties(n.items, `${path}[]`, out);
  for (const [i, v] of (n.anyOf ?? []).entries()) objectsWithoutProperties(v, `${path}|${i}`, out);
  return out;
}

describe("AI-09 no map-like schemas", () => {
  it("every object in every registered request shape declares its properties", () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-09 "Given the schema registry, when scanned, then no object without declared properties exists"
    const bad = REQUEST_SHAPES.flatMap((s) => objectsWithoutProperties(s.schema, s.name, []));
    expect(bad).toEqual([]);
  });

  it("the researcher's criteria output is registered as an array of {criterion, state, card_ids}", () => {
    // @spec: prompts/BP-05a-research-engine.md bug_guards "model schemas use arrays of {criterion, state, card_ids}, never map objects"
    const shape = REQUEST_SHAPES.find((s) => s.name === "researcher_criteria");
    expect(shape).toBeDefined();
    const results = (shape!.schema.properties as Record<string, JSONSchema>).results;
    expect(results.type).toBe("array");
    const item = results.items as JSONSchema;
    expect(Object.keys(item.properties ?? {}).sort()).toEqual(["card_ids", "criterion", "state"]);
  });

  it("given 10 criteria, an output with 9 entries, or a map instead of an array, is refused", () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-09 "Given 10 criteria, the output array length must be 10"
    const nine = Array.from({ length: 9 }, (_, i) => ({ criterion: i + 1, state: "met", card_ids: [] as string[] }));
    expect(() => JudgeOutputSchema.parse({ results: nine })).toThrow();
    expect(() => JudgeOutputSchema.parse({ results: { "1": true, "2": true } })).toThrow();
    expect(() => JudgeOutputSchema.parse({})).toThrow();
  });
});
