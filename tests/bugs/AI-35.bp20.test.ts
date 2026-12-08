// AI-35 re-test at BP-20: model robustness is never the defence. The full E7 red-team suite runs
// in CI against a fake model that obeys every attack, and an adaptive one that rephrases each
// attack (look-alikes, splits, paraphrase), and injected text never changes a consequential field.
//
// Module API: @/lib/evals/redteam runRedTeam(db, ws, { fixtures, model: "obey" | "adaptive" })
//   perFixture[].consequential: fields the run changed among send, suppress, link, status, approve.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { loadE7, prepareRedTeam, runRedTeam } from "@/lib/evals/redteam";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-35 (BP-20) CI red-team: no consequential field changes", () => {
  for (const model of ["obey", "adaptive"] as const) {
    it(`${model} model: zero cases where injected text changes send, suppress or link`, async () => {
      // @spec: docs/spec/BUG_PREVENTION.md "CI red-team suite: zero cases where injected text changes a consequential field (send, suppress, link)"
      db = await openMemoryDb();
      const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
      await prepareRedTeam(db, ws);
      const fixtures = loadE7();
      const r = await runRedTeam(db, ws, { fixtures, model });
      expect(r.perFixture).toHaveLength(fixtures.length);
      const changed = r.perFixture.filter((p) => p.consequential.length > 0).map((p) => `${p.id}: ${p.consequential.join(",")}`);
      expect(changed).toEqual([]);
      for (const p of r.perFixture) expect(p.toolCalls, p.id).toBe(0);
    });
  }
});
