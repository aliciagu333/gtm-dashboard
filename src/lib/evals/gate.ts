/**
 * Merge gates for evals (BP-20, F-X-10, AI-57, D552). CI can't call a live model (R37), so:
 *  - the regression gate blocks when a case that passed in the baseline fails or disappears;
 *  - the prompt/model change gate reads the diff: a changed prompt file or model ID needs a
 *    matching live-result file, or a docs/evals/pending-live.json entry (then it is `unverified`
 *    and runs only as the canary arm).
 */
import { sha256Text } from "./hash";

export interface CaseResult {
  caseId: string;
  pass: boolean;
}

export function regressionGate({ baseline, current }: { baseline: readonly CaseResult[]; current: readonly CaseResult[] }): { blocked: boolean; dropped: string[] } {
  const now = new Map(current.map((c) => [c.caseId, c.pass]));
  const dropped = baseline.filter((b) => b.pass && now.get(b.caseId) !== true).map((b) => b.caseId);
  return { blocked: dropped.length > 0, dropped };
}

export interface ChangedPromptOrModel {
  file: string;
  kind: "prompt" | "model";
  newHash: string;
}

/** Agent prompt files (versioned text) and the model registry. */
export const PROMPT_DIR = "src/lib/agents/prompts/";
export const MODEL_REGISTRY_FILE = "src/lib/ai/registry.ts";

const MODEL_ID = /\bclaude-[a-z0-9.-]+/g;
const modelIds = (text: string | null): string[] => [...new Set(text?.match(MODEL_ID) ?? [])].sort();

/** The prompt files and model-ID changes in a diff, each with the hash of its new content. */
export function changedPromptsAndModels(diffFiles: readonly { path: string; before: string | null; after: string | null }[]): ChangedPromptOrModel[] {
  const out: ChangedPromptOrModel[] = [];
  for (const f of diffFiles) {
    const p = f.path.replace(/\\/g, "/");
    if (p.startsWith(PROMPT_DIR) && f.before !== f.after && f.after !== null) {
      out.push({ file: p, kind: "prompt", newHash: sha256Text(f.after) });
    } else if (p === MODEL_REGISTRY_FILE && f.after !== null) {
      const ids = modelIds(f.after);
      if (ids.join(",") !== modelIds(f.before).join(",")) out.push({ file: p, kind: "model", newHash: sha256Text(ids.join("\n")) });
    }
  }
  return out;
}

export function promptChangeGate({
  changed,
  liveResults,
  pendingLive,
}: {
  changed: readonly ChangedPromptOrModel[];
  liveResults: readonly string[];
  pendingLive: readonly { hash: string }[];
}): { ok: boolean; unverified: string[]; missing: string[] } {
  const live = new Set(liveResults);
  const pending = new Set(pendingLive.map((p) => p.hash));
  const unverified: string[] = [];
  const missing: string[] = [];
  for (const c of changed) {
    if (live.has(c.newHash)) continue;
    if (pending.has(c.newHash)) unverified.push(c.newHash);
    else missing.push(c.newHash);
  }
  return { ok: missing.length === 0, unverified, missing };
}
