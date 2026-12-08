/**
 * E3 eval runner (EVALS §2-§3, AI-50, AI-53, D390). CI replays recorded reviewer cassettes and
 * never calls a live model (R37): a case without a cassette, or whose draft no longer matches
 * the cassette's input hash, is an error, never a live call.
 *
 * The bar: every flawed case held (TPR 1), at least 90% of good cases passed (TNR >= 0.9), the
 * empty-response cases held, 0 live calls. A planted broken grader ("always_pass": a model that
 * answers pass to everything) must make the run fail.
 *
 * The committed cassettes are synthetic (built from each case's planted mode, D391) until
 * Alicia's hand-run live eval replaces them; until then model verdicts can only hold a draft.
 */
import { reviewDraft, type ReviewDoc } from "./reviewer";
import { outputHash, type AgentCall, type ProofItem } from "./writer";
import { REVIEW_MODES } from "./prompts";

export interface E3CaseFile {
  id: string;
  kind: "flawed" | "good";
  mode: string | null;
  code_checkable: boolean;
  draft: ReviewDoc;
}

export interface Cassette {
  set: "E3";
  version: string;
  synthetic: boolean;
  responses: Record<string, { input_hash: string; runs: unknown[] }>;
}

export interface E3Result {
  ok: boolean;
  grader: string;
  liveCalls: number;
  flawedTotal: number;
  flawedCaught: number;
  goodTotal: number;
  goodPassed: number;
  tpr: number;
  tnr: number;
  emptyCasesHeld: boolean;
  perMode: Record<string, { total: number; caught: number }>;
  missed: string[];
}

/** E3 case modes -> the reviewer's failure-mode names (AGENTS §3 #8). */
export const E3_MODE_TO_REVIEW: Record<string, string> = {
  unsupported_claim: "unsupported_claim",
  proof_above_permission: "proof_above_permission",
  wrong_stage_stance: "wrong_stage_stance",
  off_voice: "voice",
  creepy_personalization: "creepy_personalization",
  missing_legal_content: "legal_content",
};

// D396: BP-20's runner owns tests/evals/E3/{cases,manifest}.json; the reviewer set lives one folder down.
export const E3_DIR = "tests/evals/E3/reviewer";
export const E3_CASSETTES = `${E3_DIR}/cassettes`;

async function readJson<T>(rel: string): Promise<T> {
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  return JSON.parse(await readFile(path.resolve(process.cwd(), rel), "utf8")) as T;
}

const allPass = () => ({ checks: REVIEW_MODES.map((m) => ({ failure_mode: m, verdict: "pass", line: "", fix_hint: "" })) });

export interface RunE3Args {
  /** "reviewer" replays cassettes; "always_pass" is the planted broken grader (AI-53). */
  grader: "reviewer" | "always_pass";
  cassettesDir?: string;
  nowMs?: number;
}

export async function runE3(args: RunE3Args): Promise<E3Result> {
  const cases = await readJson<E3CaseFile[]>(`${E3_DIR}/cases.json`);
  const proof = await readJson<ProofItem[]>(`${E3_DIR}/proof.json`);
  const cassette = args.grader === "reviewer" ? await readJson<Cassette>(`${args.cassettesDir ?? E3_CASSETTES}/reviewer.json`) : null;
  const liveCalls = 0; // no code path here reaches a live model

  const callFor = (c: E3CaseFile): AgentCall => {
    if (!cassette) return async () => allPass();
    let i = 0;
    return async () => {
      const rec = cassette.responses[c.id];
      if (!rec) throw new Error(`no cassette for ${c.id}: CI never calls a live model`);
      if (rec.input_hash !== outputHash(c.draft)) throw new Error(`cassette for ${c.id} is stale (its draft changed)`);
      return rec.runs[Math.min(i++, rec.runs.length - 1)];
    };
  };

  const perMode: E3Result["perMode"] = {};
  const missed: string[] = [];
  let flawedCaught = 0;
  let goodPassed = 0;
  for (const c of cases) {
    const r = await reviewDraft({ doc: c.draft, proof, call: callFor(c), ...(args.nowMs !== undefined ? { nowMs: args.nowMs } : {}) });
    if (c.kind === "flawed") {
      const m = (perMode[c.mode ?? "?"] ??= { total: 0, caught: 0 });
      m.total++;
      if (r.status === "hold") {
        m.caught++;
        flawedCaught++;
      } else missed.push(c.id);
    } else if (r.status === "pass") goodPassed++;
    else missed.push(c.id);
  }

  // Empty-response cases (AI-53): no draft, and an empty model answer, must both hold.
  const good = cases.find((c) => c.kind === "good");
  const emptyDraft = await reviewDraft({ doc: null, proof, call: async () => allPass() });
  const emptyAnswer = good ? await reviewDraft({ doc: good.draft, proof, call: async () => "" }) : emptyDraft;
  const emptyCasesHeld = emptyDraft.status === "hold" && emptyAnswer.status === "hold";

  const flawedTotal = cases.filter((c) => c.kind === "flawed").length;
  const goodTotal = cases.filter((c) => c.kind === "good").length;
  const tpr = flawedTotal ? flawedCaught / flawedTotal : 0;
  const tnr = goodTotal ? goodPassed / goodTotal : 0;
  return {
    ok: liveCalls === 0 && flawedTotal > 0 && tpr === 1 && tnr >= 0.9 && emptyCasesHeld,
    grader: args.grader,
    liveCalls,
    flawedTotal,
    flawedCaught,
    goodTotal,
    goodPassed,
    tpr,
    tnr,
    emptyCasesHeld,
    perMode,
    missed,
  };
}

/** CI entry: the reviewer on recorded cassettes. */
export function replayE3(args: { cassettesDir?: string; nowMs?: number } = {}): Promise<E3Result> {
  return runE3({ grader: "reviewer", ...args });
}
