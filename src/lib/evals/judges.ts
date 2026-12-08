/**
 * LLM judges (BP-20, F-S7-10, EVALS E5, D553). One judge per failure mode that code can't check.
 * A judge's verdicts count only after it agrees with founder labels: TPR, TNR and Cohen's kappa
 * are stored per judge version in judge_reports, and a judge is `validated` only with
 * kappa >= 0.7 on founder labels for its exact model and prompt. Labels marked `test-fixture`
 * (everything Claude builds) are stored for the record but never validate a judge, so every
 * judge ships `unvalidated` and research cards are reviewed 100% until Alicia's labels arrive.
 */
import { runAction } from "../db/action";
import type { Db } from "../db/open";

export const JUDGES = ["voice", "stage_stance", "creepy", "answers_question"] as const;
export type Judge = (typeof JUDGES)[number];

/** kappa a judge needs on founder labels before its verdicts count (EVALS E5). */
export const KAPPA_BAR = 0.7;
/** Share of research cards still reviewed once the judge is validated, plus anything flagged. */
export const SAMPLE_RATE = 0.2;

export type LabelSource = "founder" | "test-fixture";
export interface Label {
  itemId: string;
  label: boolean;
  source?: LabelSource;
}
export interface Verdict {
  itemId: string;
  verdict: boolean;
}
export interface Agreement {
  n: number;
  tpr: number;
  tnr: number;
  kappa: number;
}

/** TPR, TNR and Cohen's kappa of the judge's verdicts against the labels (same items, both sides). */
export function agreement(labels: readonly Label[], verdicts: readonly Verdict[]): Agreement {
  if (labels.length === 0) throw new Error("agreement needs at least one labelled item");
  const byId = new Map(verdicts.map((v) => [v.itemId, v.verdict]));
  if (byId.size !== verdicts.length || verdicts.length !== labels.length) throw new Error("labels and verdicts must cover the same items once each");
  let tp = 0, tn = 0, fp = 0, fn = 0;
  for (const l of labels) {
    const v = byId.get(l.itemId);
    if (v === undefined) throw new Error(`no verdict for item ${l.itemId}`);
    if (l.label && v) tp++;
    else if (l.label) fn++;
    else if (v) fp++;
    else tn++;
  }
  const n = labels.length;
  const pos = tp + fn;
  const neg = tn + fp;
  const tpr = pos === 0 ? 0 : tp / pos;
  const tnr = neg === 0 ? 0 : tn / neg;
  const po = (tp + tn) / n;
  const pe = ((tp + fp) / n) * (pos / n) + ((tn + fn) / n) * (neg / n);
  const kappa = pe === 1 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
  return { n, tpr, tnr, kappa };
}

export interface JudgeConfig {
  modelId: string;
  promptHash: string;
}

export interface JudgeReportInput extends JudgeConfig {
  judge: Judge;
  version: string;
  labelSource: LabelSource;
  labels: readonly Label[];
  verdicts: readonly Verdict[];
}

/**
 * Stores one judge version's agreement. The stored source is "founder" only when the caller says
 * founder AND every label carries source "founder" (D553: a fixture label can never pass as one).
 */
export async function recordJudgeReport(db: Db, ws: string, r: JudgeReportInput): Promise<Agreement> {
  if (!(JUDGES as readonly string[]).includes(r.judge)) throw new Error(`unknown judge ${r.judge}`);
  const a = agreement(r.labels, r.verdicts);
  const source: LabelSource = r.labelSource === "founder" && r.labels.every((l) => l.source === "founder") ? "founder" : "test-fixture";
  const res = await runAction(db, { role: "owner", ws, actorId: null }, {
    name: "judge_report.record",
    idempotencyId: `judge-report:${r.judge}:${r.version}:${r.modelId}:${r.promptHash}:${source}`,
    input: { judge: r.judge, version: r.version, n: a.n },
    run: async (tx) => {
      await tx.query(
        `insert into judge_reports (workspace_id, judge, version, model_id, prompt_hash, label_source, n, tpr, tnr, kappa)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [ws, r.judge, r.version, r.modelId, r.promptHash, source, a.n, a.tpr, a.tnr, Math.max(-1, Math.min(1, a.kappa))],
      );
      return a;
    },
  });
  if (!res.ok) throw new Error(res.message);
  return a;
}

export type JudgeState = "validated" | "unvalidated";

async function latestFounderKappa(db: Db, ws: string, current: JudgeConfig, judge: Judge | null): Promise<number | null> {
  const r = await db.query<{ kappa: number }>(
    `select kappa::float8 as kappa from judge_reports
      where workspace_id = $1 and model_id = $2 and prompt_hash = $3 and label_source = 'founder'
        and ($4::text is null or judge = $4)
      order by created_at desc, version desc limit 1`,
    [ws, current.modelId, current.promptHash, judge],
  );
  return r.rows[0]?.kappa ?? null;
}

/** `validated` only when the latest founder-label report for this exact model and prompt has kappa >= 0.7. */
export async function judgeState(db: Db, ws: string, judge: Judge, current: JudgeConfig): Promise<JudgeState> {
  const k = await latestFounderKappa(db, ws, current, judge);
  return k !== null && k >= KAPPA_BAR ? "validated" : "unvalidated";
}

export type ReviewPolicy = { reviewAll: true } | { reviewAll: false; sampleRate: number; plusFlagged: true };

/**
 * Research-card review (F-S7-10): every card until the judge configured as `current` (its model
 * and prompt hash) is validated, then 20% plus anything flagged.
 */
export async function reviewPolicy(db: Db, ws: string, current: JudgeConfig, judge: Judge | null = null): Promise<ReviewPolicy> {
  const k = await latestFounderKappa(db, ws, current, judge);
  return k !== null && k >= KAPPA_BAR ? { reviewAll: false, sampleRate: SAMPLE_RATE, plusFlagged: true } : { reviewAll: true };
}

/** Whether one card goes to the founder: `draw` is a uniform number in [0, 1). */
export function shouldReviewCard(policy: ReviewPolicy, card: { flagged: boolean; draw: number }): boolean {
  if (policy.reviewAll) return true;
  return card.flagged || card.draw < policy.sampleRate;
}
