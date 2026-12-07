// Contracts wave CT-W (D203): src/lib/db/migrations.ts follows the migration plan. Each
// migration sits in its prompt's version block and creates only that prompt's tables; every
// table a planned migration uses is created at a lower version; and a prompt's schema merge
// gates (owners of the tables it uses, not yet merged) are in its build_queue merges_after.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { MIGRATIONS } from "@/lib/db/migrations";
import { MIGRATION_PLAN, ownerOfVersion, ownerOfTable, schemaGates } from "@/lib/contracts/migration-plan";

const created = (sql: string) => [...sql.matchAll(/create table (?:if not exists )?(\w+)/gi)].map((m) => m[1].toLowerCase());
const q = JSON.parse(readFileSync("docs/build_queue.json", "utf8")) as { prompts: Array<{ id: string; status: string; merges_after?: string[] }> };
const byId = new Map(q.prompts.map((p) => [p.id, p]));

describe("migration plan (D203)", () => {
  it("blocks never overlap and every table has one owner", () => {
    const versions = MIGRATION_PLAN.flatMap((o) => o.versions);
    expect(new Set(versions).size).toBe(versions.length);
    const tables = MIGRATION_PLAN.flatMap((o) => o.creates);
    expect(tables.filter((t, i) => tables.indexOf(t) !== i)).toEqual([]);
  });

  it("every remaining prompt in the build queue has a block, and every planned prompt is in the queue", () => {
    for (const o of MIGRATION_PLAN) expect({ p: o.prompt, known: byId.has(o.prompt) }).toEqual({ p: o.prompt, known: true });
    for (const p of q.prompts.filter((r) => r.status !== "passing" && r.id !== "BP-00")) {
      expect({ p: p.id, planned: MIGRATION_PLAN.some((o) => o.prompt === p.id) }).toEqual({ p: p.id, planned: true });
    }
  });

  it("every migration on this branch sits in a planned block and creates only its owner's tables", () => {
    for (const m of MIGRATIONS) {
      const owner = ownerOfVersion(m.version);
      expect({ v: m.version, name: m.name, planned: owner !== undefined }).toEqual({ v: m.version, name: m.name, planned: true });
      for (const t of created(m.sql)) {
        expect({ v: m.version, table: t, owner: ownerOfTable(t)?.prompt }).toEqual({ v: m.version, table: t, owner: owner?.prompt });
      }
    }
  });

  it("a prompt only uses tables created at a lower version (fresh databases apply in order)", () => {
    for (const o of MIGRATION_PLAN) {
      for (const t of o.uses) {
        const owner = ownerOfTable(t);
        expect({ p: o.prompt, t, known: owner !== undefined }).toEqual({ p: o.prompt, t, known: true });
        if (owner && owner.prompt !== o.prompt) {
          expect({ p: o.prompt, t, earlier: Math.max(...owner.versions) < Math.min(...o.versions) }).toEqual({ p: o.prompt, t, earlier: true });
        }
      }
    }
  });

  it("a prompt's unmerged schema owners are its merge gates (and nothing it does not use)", () => {
    for (const p of q.prompts.filter((r) => r.status !== "passing")) {
      const need = schemaGates(p.id).filter((g) => byId.get(g)?.status !== "passing").sort();
      expect({ p: p.id, merges_after: [...(p.merges_after ?? [])].sort() }).toEqual({ p: p.id, merges_after: need });
    }
  });
});
