/**
 * The regression check BP-28's Approve runs, in the founder's browser (BP-20 follow-up, D557).
 *
 * It replays BP-20's recorded public synthetic regression set (E10, bundled by
 * scripts/evals/bundle-regression.mjs) through BP-20's own runner, grader and gate (CC-09), and
 * never calls a model. Every check fails closed:
 *  - a cassette whose key, prompt hash or model doesn't match the set is stale ("re-record");
 *  - an empty set, an empty or missing cassette, or no replay at all fails (AI-53);
 *  - a case that passes in the recorded baseline and fails now blocks (F-X-10).
 * A change to an agent prompt makes the recordings stale (D552), so it needs a live part. That part
 * is estimated first at the worst-case price and compared with the cap left today; with no live
 * runner in the browser it is never run, so Approve stays disabled with PROMPT_NEEDS_LIVE.
 */
import bundleJson from "./regression-bundle.json";
import { runSet, DEFAULT_K, type EvalCase } from "./runner";
import { regressionGrader } from "./graders";
import { regressionGate } from "./regression-gate";
import type { Cassette } from "./cassette";
import { worstCaseCallUsd } from "@/lib/cost/estimate";
import type { DiffLine } from "@/lib/proposals/rules";
import type { RegressionRunner } from "@/lib/proposals/store";

export interface RegressionBundle {
  set: string;
  promptVersion: string;
  promptHash: string;
  modelId: string;
  cases: Array<{ id: string; expect: "pass" | "fail"; input: string }>;
  cassettes: Cassette[];
}

export const REGRESSION_BUNDLE = bundleJson as RegressionBundle;

/** Config keys whose change edits an agent prompt: the recordings no longer apply (D552). */
const PROMPT_KEYS: readonly string[] = ["prompts"];

/** One regression call at its largest: the case and the rules in, a short verdict out. */
const CALL_PLAN = { inputTokens: 4_000, maxTokens: 500 };

export const PROMPT_NEEDS_LIVE =
  "this change edits an agent's instructions, so it needs a fresh run of the AI model, which can't run in this browser yet";

/** The most one live call of the set's model can cost (BP-03d's worst-case price). */
export function liveCallUsd(bundle: RegressionBundle): number {
  return worstCaseCallUsd({ model: bundle.modelId, ...CALL_PLAN });
}

function liveCalls(bundle: RegressionBundle, configKey: string, k: number): number {
  return PROMPT_KEYS.includes(configKey) ? bundle.cases.length * k : 0;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Same formula as ./cassette cassetteKey, with the browser's digest. */
const keyOf = (promptVersion: string, modelId: string, input: string) => sha256Hex(JSON.stringify([promptVersion, modelId, input]));

/** Why a cassette can't be replayed for this set, or null when it can. */
async function staleReason(b: RegressionBundle, c: Cassette): Promise<string | null> {
  const id = c.caseId ?? "a cassette";
  if (c.kind !== "live" && c.kind !== "authored") return `${id}: the recording doesn't say whether it is live or authored: re-record`;
  if (c.promptVersion !== b.promptVersion || c.promptHash !== b.promptHash) return `${id}: the recording doesn't match the current prompt: re-record`;
  if (c.modelId !== b.modelId) return `${id}: the recording doesn't match the current model: re-record`;
  if (c.key !== (await keyOf(c.promptVersion, c.modelId, c.input))) return `${id}: the recording doesn't match its key: re-record`;
  return null;
}

export function browserRegression(deps: { bundle?: RegressionBundle; capLeftUsd: () => Promise<number>; k?: number }): RegressionRunner {
  const bundle = deps.bundle ?? REGRESSION_BUNDLE;
  const k = deps.k ?? DEFAULT_K;
  return {
    async estimate({ configKey }: { configKey: string; diff: DiffLine[] }) {
      const calls = liveCalls(bundle, configKey, k);
      if (calls === 0) return { liveCostUsd: 0, overCostCap: false };
      const liveCostUsd = calls * liveCallUsd(bundle);
      let left: number;
      try {
        left = await deps.capLeftUsd();
      } catch {
        return { liveCostUsd, overCostCap: true };
      }
      return { liveCostUsd, overCostCap: !(Number.isFinite(left) && liveCostUsd <= left) };
    },

    async run({ configKey }: { configKey: string; diff: DiffLine[] }) {
      const runId = `e10-replay-${globalThis.crypto.randomUUID()}`;
      const fail = (failures: string[]) => ({ runId, passed: false, failures });
      // No live runner exists in the browser: a live part is never run, it fails closed.
      if (liveCalls(bundle, configKey, k) > 0) return fail([PROMPT_NEEDS_LIVE]);
      if (bundle.cases.length === 0) return fail([`${bundle.set}: the check set has no cases`]);

      const stale: string[] = [];
      const byKey = new Map<string, Cassette>();
      for (const c of bundle.cassettes) {
        const why = await staleReason(bundle, c);
        if (why) stale.push(why);
        else byKey.set(c.key, c);
      }
      if (stale.length) return fail(stale);

      const keys = new Map<string, string>();
      for (const c of bundle.cases) keys.set(c.id, await keyOf(bundle.promptVersion, bundle.modelId, c.input));
      const cases: EvalCase[] = bundle.cases.map((c) => ({ id: c.id, expect: c.expect, input: c.input }));
      const result = await runSet({
        set: bundle.set,
        cases,
        grader: regressionGrader,
        k,
        replay: (caseId) => {
          const hit = byKey.get(keys.get(caseId) ?? "");
          if (!hit) throw new Error(`no recording for ${bundle.set}/${caseId}: re-record`);
          return hit.response?.text ?? null;
        },
      });
      // The recorded baseline: every case in the set passes (CI keeps it at 100%).
      const failed = new Set(result.failures);
      const gate = regressionGate({
        baseline: bundle.cases.map((c) => ({ caseId: c.id, pass: true })),
        current: bundle.cases.map((c) => ({ caseId: c.id, pass: !failed.has(c.id) })),
      });
      if (gate.blocked || !result.ok) {
        const n = gate.dropped.length;
        return fail([
          `${n} of ${bundle.cases.length} check cases changed their result (${gate.dropped.join(", ")})`,
          ...result.reasons.filter((r) => !gate.dropped.some((id) => r.startsWith(`${id} `))),
        ].filter((s, i) => i > 0 || n > 0));
      }
      return { runId, passed: true, failures: [] };
    },
  };
}
