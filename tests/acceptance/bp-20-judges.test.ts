// BP-20 tests-first (tests-ahead draft): LLM judges validated against founder labels (F-S7-10),
// the judge_reports table, the research-card review policy, pairwise position bias (AI-51) and
// re-validation after a model or prompt change (AI-52).
//
// Module API these tests fix for the builder:
//   @/lib/evals/judges
//     JUDGES = ["voice", "stage_stance", "creepy", "answers_question"]  (one per failure mode code can't check)
//     agreement(labels: { itemId, label }[], verdicts: { itemId, verdict }[]) -> { n, tpr, tnr, kappa }
//     recordJudgeReport(db, ws, { judge, version, modelId, promptHash, labelSource, labels, verdicts })
//       -> stores TPR, TNR, kappa per version in judge_reports
//     judgeState(db, ws, judge, { modelId, promptHash }) -> "validated" | "unvalidated" | "needs_revalidation"
//       validated only with kappa >= 0.7 on founder labels (never "test-fixture", D553) for this
//       exact model and prompt; a changed model or prompt -> needs_revalidation (AI-52)
//     reviewPolicy(db, ws, current) -> { reviewAll: true } | { reviewAll: false, sampleRate: 0.2, plusFlagged: true }
//     shouldReviewCard(policy, { flagged, draw }) -> boolean   (draw in [0, 1))
//   @/lib/evals/pairwise  pairwiseCompare(judge, a, b) -> "A" | "B" | "tie" (both orders; only consistent wins count)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, rawClient, type Db } from "../support/db";
import { fixtureLabels, verdictsFrom } from "../support/evals";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { runMigrations } from "../../src/lib/db/migrate";
import { JUDGES, agreement, recordJudgeReport, judgeState, reviewPolicy, shouldReviewCard } from "@/lib/evals/judges";
import { pairwiseCompare } from "@/lib/evals/pairwise";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const wsOf = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
const CURRENT = { modelId: "claude-haiku-5-5", promptHash: "judge-voice-v2" };

describe("BP-20 judge validation (F-S7-10)", () => {
  it("one judge per failure mode that code can't check", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "one per failure mode that code can't check (voice, stage stance, creepy personalization, answers-the-question)"
    expect([...JUDGES].sort()).toEqual(["answers_question", "creepy", "stage_stance", "voice"]);
  });

  it("agreement computes TPR, TNR and Cohen's kappa against hand-computed values", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "its TPR, TNR and κ against founder labels are stored"
    // 100 items: 60 positive, 40 negative; the judge misses 6 positives and passes 4 negatives.
    const labels = fixtureLabels(100, (i) => i < 60);
    const verdicts = verdictsFrom(labels, [0, 1, 2, 3, 4, 5, 60, 61, 62, 63]);
    const a = agreement(labels, verdicts);
    expect(a.n).toBe(100);
    expect(a.tpr).toBeCloseTo(54 / 60, 6);
    expect(a.tnr).toBeCloseTo(36 / 40, 6);
    // po = 0.90; pe = 0.58*0.60 + 0.42*0.40 = 0.516; kappa = (0.90 - 0.516) / (1 - 0.516)
    expect(a.kappa).toBeCloseTo((0.9 - 0.516) / (1 - 0.516), 6);
  });

  it("agreement on mismatched or empty item sets is refused, not computed", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Each eval has a known-bad control that must fail"
    const labels = fixtureLabels(10, (i) => i < 5);
    expect(() => agreement([], [])).toThrow();
    expect(() => agreement(labels, verdictsFrom(labels).slice(1))).toThrow();
  });

  it("each judge version stores its TPR, TNR and kappa in judge_reports", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "TPR, TNR and κ stored per version in judge_reports"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const labels = fixtureLabels(150, (i) => i % 3 !== 0);
    await recordJudgeReport(db, ws, { judge: "voice", version: "v1", ...CURRENT, labelSource: "test-fixture", labels, verdicts: verdictsFrom(labels, [1, 2]) });
    await recordJudgeReport(db, ws, { judge: "voice", version: "v2", ...CURRENT, labelSource: "test-fixture", labels, verdicts: verdictsFrom(labels) });
    const r = await db.query<{ version: string; tpr: number; tnr: number; kappa: number }>(
      "select version, tpr::float8 as tpr, tnr::float8 as tnr, kappa::float8 as kappa from judge_reports where judge = 'voice' order by version",
    );
    expect(r.rows.map((x) => x.version)).toEqual(["v1", "v2"]);
    expect(r.rows[1]).toMatchObject({ tpr: 1, tnr: 1, kappa: 1 });
    expect(r.rows[0].kappa).toBeLessThan(1);
  });

  it("judges trained only on test-fixture labels ship unvalidated, however good their kappa (D553)", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "the judges ship `unvalidated`"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const labels = fixtureLabels(150, (i) => i % 2 === 0);
    await recordJudgeReport(db, ws, { judge: "voice", version: "v1", ...CURRENT, labelSource: "test-fixture", labels, verdicts: verdictsFrom(labels) });
    expect(await judgeState(db, ws, "voice", CURRENT)).toBe("unvalidated");
    expect(await reviewPolicy(db, ws, CURRENT)).toEqual({ reviewAll: true });
  });

  it("research cards are reviewed 100% until kappa >= 0.7 on founder labels, then 20% plus anything flagged", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "research cards are reviewed 100% until κ ≥ 0.7, then 20% plus flagged (F-S7-10)"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const labels = fixtureLabels(150, (i) => i % 2 === 0).map((l) => ({ ...l, source: "founder" as const }));
    // kappa 0.6: still review everything
    const weak = verdictsFrom(labels, Array.from({ length: 30 }, (_, i) => i * 5));
    expect(agreement(labels, weak).kappa).toBeLessThan(0.7);
    await recordJudgeReport(db, ws, { judge: "voice", version: "v1", ...CURRENT, labelSource: "founder", labels, verdicts: weak });
    expect(await judgeState(db, ws, "voice", CURRENT)).toBe("unvalidated");
    let policy = await reviewPolicy(db, ws, CURRENT);
    expect(policy).toEqual({ reviewAll: true });
    expect(shouldReviewCard(policy, { flagged: false, draw: 0.99 })).toBe(true);
    // kappa >= 0.7 on founder labels for this model and prompt
    await recordJudgeReport(db, ws, { judge: "voice", version: "v2", ...CURRENT, labelSource: "founder", labels, verdicts: verdictsFrom(labels, [3, 8]) });
    expect(await judgeState(db, ws, "voice", CURRENT)).toBe("validated");
    policy = await reviewPolicy(db, ws, CURRENT);
    expect(policy).toEqual({ reviewAll: false, sampleRate: 0.2, plusFlagged: true });
    expect(shouldReviewCard(policy, { flagged: true, draw: 0.99 })).toBe(true);
    expect(shouldReviewCard(policy, { flagged: false, draw: 0.1 })).toBe(true);
    expect(shouldReviewCard(policy, { flagged: false, draw: 0.5 })).toBe(false);
    let reviewed = 0;
    for (let i = 0; i < 1000; i++) if (shouldReviewCard(policy, { flagged: false, draw: i / 1000 })) reviewed++;
    expect(reviewed).toBe(200);
  });

  it("a model update: the judge needs re-validation before its verdicts count (AI-52)", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "Given a model update Then judges are re-validated before their verdicts count (AI-52)"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const labels = fixtureLabels(150, (i) => i % 2 === 0).map((l) => ({ ...l, source: "founder" as const }));
    await recordJudgeReport(db, ws, { judge: "voice", version: "v1", ...CURRENT, labelSource: "founder", labels, verdicts: verdictsFrom(labels) });
    expect(await judgeState(db, ws, "voice", CURRENT)).toBe("validated");
    const upgraded = { ...CURRENT, modelId: "claude-haiku-5-6" };
    expect(await judgeState(db, ws, "voice", upgraded)).toBe("needs_revalidation");
    expect(await reviewPolicy(db, ws, upgraded)).toEqual({ reviewAll: true });
    const reprompted = { ...CURRENT, promptHash: "judge-voice-v3" };
    expect(await judgeState(db, ws, "voice", reprompted)).toBe("needs_revalidation");
  });
});

describe("BP-20 pairwise judges (AI-51)", () => {
  const firstAlwaysWins = async (x: string, _y: string) => (x.length >= 0 ? "first" : "second") as "first" | "second";
  const prefersLonger = async (x: string, y: string) => (x.length >= y.length ? "first" : "second") as "first" | "second";

  it("a judge that always picks the first position yields a tie, not a win", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "Given a pairwise judge Then results hold with A and B swapped (AI-51)"
    expect(await pairwiseCompare(firstAlwaysWins, "draft A", "draft B")).toBe("tie");
  });

  it("a consistent preference wins in both orders", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Evaluate both orders and count only consistent wins"
    expect(await pairwiseCompare(prefersLonger, "a longer draft", "short")).toBe("A");
    expect(await pairwiseCompare(prefersLonger, "short", "a longer draft")).toBe("B");
  });
});

describe("BP-20 judge_reports migration", () => {
  it("judge_reports has judge, version, tpr, tnr, kappa plus the model and prompt it was measured on; values are bounded", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "Migrations: judge_reports (DATA_MODEL §3e) with constraints"
    db = await openMemoryDb();
    const cols = (await db.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = 'judge_reports'")).rows.map((r) => r.c);
    for (const c of ["judge", "version", "tpr", "tnr", "kappa", "model_id", "prompt_hash", "label_source", "n"]) expect(cols).toContain(c);
    const ws = await wsOf(db);
    const insert = (tpr: number, kappa: number, judge = "voice") =>
      db!.raw.query(
        "insert into judge_reports (workspace_id, judge, version, model_id, prompt_hash, label_source, n, tpr, tnr, kappa) values ($1, $2, 'v9', 'm', 'p', 'founder', 10, $3, 0.5, $4)",
        [ws, judge, tpr, kappa],
      );
    await insert(0.5, 0.2);
    await expect(insert(1.5, 0.2)).rejects.toThrow();
    await expect(insert(0.5, 1.2)).rejects.toThrow();
    await expect(insert(0.5, 0.2, "helpfulness")).rejects.toThrow(); // only the four judges (AI-59: no generic metric)
  });

  it("a database from before BP-20 upgrades cleanly", async () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "an upgrade fixture (BP-01a)"
    const first = MIGRATIONS.find((m) => m.sql.search(/create table (if not exists )?judge_reports\b/i) >= 0);
    expect(first, "BP-20's migration creates judge_reports").toBeDefined();
    const client = await rawClient();
    await runMigrations(client, MIGRATIONS.filter((m) => m.version < first!.version));
    await client.query("insert into workspaces (name) values ('Old')");
    const r = await runMigrations(client, MIGRATIONS);
    expect(r.failed).toBeUndefined();
    expect(r.readOnly).toBe(false);
    expect((await client.query<{ n: number }>("select count(*)::int as n from judge_reports")).rows[0].n).toBe(0);
  });
});
