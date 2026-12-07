// AI-10 (re-test in BP-05a; home BP-07): range constraints are validated in code after the
// call; "Meets 11 of 10" is a validation failure that is logged, never clamped.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, withStage } from "../support/research-engine";
import { JudgeOutputSchema } from "@/lib/research/schemas";
import { upsertAccount } from "@/lib/research/accounts";
import { applyModelCriteria } from "@/lib/research/rubric";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const ten = (state = "unknown") => Array.from({ length: 10 }, (_, i) => ({ criterion: i + 1, state, card_ids: [] as string[] }));

describe("AI-10 out-of-range model values fail validation", () => {
  it("met_count 11, criterion 11 or criterion 0 are refused, not clamped", () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-10 "Given model output met_count:11, then validation fails"
    expect(() => JudgeOutputSchema.parse({ results: ten(), met_count: 11 })).toThrow();
    const bad = ten();
    bad[9] = { criterion: 11, state: "unknown", card_ids: [] };
    expect(() => JudgeOutputSchema.parse({ results: bad })).toThrow();
    bad[9] = { criterion: 0, state: "unknown", card_ids: [] };
    expect(() => JudgeOutputSchema.parse({ results: bad })).toThrow();
  });

  it("a refused output is logged and writes no criterion check", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-10 "then validation fails and it is logged"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
    const accountId = a.ok && a.data ? a.data.accountId : "";
    const diag0 = await count(db, "select 1 from diagnostics");
    const r = await applyModelCriteria(db, { ws: ctx.ws, accountId, raw: { results: ten("met"), met_count: 11 } });
    expect(r.ok).toBe(false);
    expect(await count(db, "select 1 from diagnostics")).toBeGreaterThan(diag0);
    expect(await count(db, "select 1 from criterion_checks where account_id = $1", [accountId])).toBe(0);
  });
});
