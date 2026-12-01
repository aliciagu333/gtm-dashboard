// CC-10: naming drift between a spec glossary term and the schema must be caught.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkGlossary } from "../../tooling/checks/glossary.mjs";
import { fixture } from "../support/helpers";

function load() {
  const schema = JSON.parse(readFileSync(fixture("glossary-drift", "schema.json"), "utf8"));
  const glossaryText = readFileSync(fixture("glossary-drift", "glossary.yaml"), "utf8");
  const terms: Record<string, string> = {};
  for (const line of glossaryText.split("\n")) {
    const m = line.match(/^\s{2}([A-Za-z_]+):\s*([A-Za-z_]+)\s*$/);
    if (m) terms[m[1]!] = m[2]!;
  }
  return { terms, tables: schema.tables as string[] };
}

describe("CC-10 glossary/schema drift", () => {
  it("flags a term whose table is missing from the schema", () => {
    const { terms, tables } = load();
    const r = checkGlossary({ terms, tables });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/suppression_entries/);
  });

  it("passes when every term maps to an existing table", () => {
    const r = checkGlossary({ terms: { people: "people" }, tables: ["people"] });
    expect(r.ok).toBe(true);
  });
});
