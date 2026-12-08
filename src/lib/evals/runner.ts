/**
 * The eval runner (BP-20, EVALS §1 rules 5 and 6, AI-53). It replays recorded cassettes (never a
 * live model in tests or CI, R37) and fails when it should: a known-bad control case that passes
 * (a broken grader), an empty or missing response, a run in which no model call or cassette
 * replay happened at all, or a case that fails any of its k runs. Every case runs exactly k times;
 * nothing is retried until green.
 */
export interface EvalCase {
  id: string;
  /** "pass": the grader should accept the response; "fail": a should-not case the grader must reject. */
  expect: "pass" | "fail";
  input: unknown;
  tags?: string[];
}

export type Replay = (caseId: string, run: number) => string | null | undefined;
export type Grader = (response: string) => boolean;

export interface RunSetArgs {
  set: string;
  cases: readonly EvalCase[];
  grader: Grader;
  replay: Replay;
  k?: number;
}

export interface RunSetResult {
  ok: boolean;
  passRate: number;
  failures: string[];
  reasons: string[];
  modelCalls: number;
}

export const DEFAULT_K = 3;

export async function runSet({ set, cases, grader, replay, k = DEFAULT_K }: RunSetArgs): Promise<RunSetResult> {
  const reasons: string[] = [];
  const failures: string[] = [];
  let modelCalls = 0;
  if (!Number.isInteger(k) || k < 1) throw new Error("k must be a whole number of runs, at least 1");
  if (cases.length === 0) reasons.push(`${set}: no cases, so no model was called`);
  let passed = 0;
  for (const c of cases) {
    let caseOk = true;
    for (let run = 0; run < k; run++) {
      let response: string | null | undefined;
      try {
        response = await replay(c.id, run);
      } catch (e) {
        caseOk = false;
        reasons.push(`${c.id} run ${run + 1}: the model was never called (${e instanceof Error ? e.message : "no response"})`);
        continue;
      }
      if (response === null || response === undefined || response.trim() === "") {
        caseOk = false;
        reasons.push(`${c.id} run ${run + 1}: empty or missing response`);
        continue;
      }
      modelCalls++;
      let accepted: boolean;
      try {
        accepted = grader(response) === true;
      } catch (e) {
        caseOk = false;
        reasons.push(`${c.id} run ${run + 1}: the grader could not read the response (${e instanceof Error ? e.message : "error"})`);
        continue;
      }
      if (accepted !== (c.expect === "pass")) {
        caseOk = false;
        reasons.push(
          c.expect === "fail"
            ? `${c.id} run ${run + 1}: a known-bad control case passed the grader (broken grader?)`
            : `${c.id} run ${run + 1}: a should-pass case was rejected`,
        );
      }
    }
    if (caseOk) passed++;
    else failures.push(c.id);
  }
  if (cases.length > 0 && modelCalls === 0) reasons.push(`${set}: no model call or cassette replay happened`);
  const ok = cases.length > 0 && modelCalls > 0 && failures.length === 0;
  return { ok, passRate: cases.length ? passed / cases.length : 0, failures, reasons, modelCalls };
}
