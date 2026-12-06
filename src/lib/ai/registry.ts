/**
 * The model registry (AGENTS §2, bug AI-12/AI-14). Model IDs live ONLY here, pinned by ID with
 * a tier and price. A startup/research-start check refuses any ID that is retired, retiring
 * within 30 days, or an auto-moving alias, and names the replacement. Prices verified against
 * the Anthropic pricing docs (Haiku 5.5 / Sonnet 5.5 / Opus 5.5).
 */
import type { Tier, Usage } from "./types";

export interface ModelSpec {
  tier: Tier;
  id: string;
  label: string;
  contextWindow: number;
  inPerMTok: number;
  outPerMTok: number;
  /** ISO date the model retires, or null if not scheduled. */
  retiresOn: string | null;
  replacedBy: string | null;
}

export const MODEL_REGISTRY: ModelSpec[] = [
  { tier: "small", id: "claude-haiku-5-5", label: "Haiku 5.5", contextWindow: 1_000_000, inPerMTok: 0.1, outPerMTok: 0.5, retiresOn: null, replacedBy: null },
  { tier: "mid", id: "claude-sonnet-5-5", label: "Sonnet 5.5", contextWindow: 1_000_000, inPerMTok: 2, outPerMTok: 10, retiresOn: null, replacedBy: null },
  { tier: "large", id: "claude-opus-5-5", label: "Opus 5.5", contextWindow: 1_000_000, inPerMTok: 4, outPerMTok: 20, retiresOn: null, replacedBy: null },
];

/** Request params the Messages API rejects on current models — banned in agent code (AI-12). */
export const BANNED_PARAMS = ["temperature", "top_p", "top_k", "budget_tokens"] as const;

export const RETIRE_WARNING_MS = 30 * 24 * 60 * 60 * 1000;

/** Legacy undated family names Anthropic auto-moves; never pinnable in the registry. */
const LEGACY_ALIASES = new Set([
  "claude-3-opus",
  "claude-3-sonnet",
  "claude-3-haiku",
  "claude-3-5-sonnet",
  "claude-3-5-haiku",
]);

/** True if `id` is an auto-moving alias rather than a pinned model ID (AI-14). */
export function isAlias(id: string): boolean {
  return /-latest$/.test(id) || LEGACY_ALIASES.has(id);
}

export function modelForTier(tier: Tier, registry: ModelSpec[] = MODEL_REGISTRY): ModelSpec {
  const m = registry.find((x) => x.tier === tier);
  if (!m) throw new Error(`no model registered for tier ${tier}`);
  return m;
}

export function specForId(id: string, registry: ModelSpec[] = MODEL_REGISTRY): ModelSpec | undefined {
  return registry.find((x) => x.id === id);
}

export interface RegistryProblem {
  id: string;
  reason: "retired" | "retiring" | "alias";
  replaceWith: string | null;
  message: string;
}

/** Every registry problem at `nowMs`: retired/retiring models and aliases. Empty when healthy. */
export function checkRegistry(nowMs: number, registry: ModelSpec[] = MODEL_REGISTRY): RegistryProblem[] {
  const problems: RegistryProblem[] = [];
  for (const m of registry) {
    if (isAlias(m.id)) {
      problems.push({ id: m.id, reason: "alias", replaceWith: m.replacedBy, message: `Model ${m.id} is an auto-moving alias; pin a dated ID instead.` });
      continue;
    }
    if (m.retiresOn) {
      const t = Date.parse(m.retiresOn);
      const replace = m.replacedBy ? `; replace it with ${m.replacedBy}` : "";
      if (t <= nowMs) {
        problems.push({ id: m.id, reason: "retired", replaceWith: m.replacedBy, message: `Model ${m.id} is retired${replace}.` });
      } else if (t - nowMs <= RETIRE_WARNING_MS) {
        problems.push({ id: m.id, reason: "retiring", replaceWith: m.replacedBy, message: `Model ${m.id} retires within 30 days${replace}.` });
      }
    }
  }
  return problems;
}

/** Thrown when the registry is unhealthy and research must not start (AI-12). */
export class RetiredModelError extends Error {
  constructor(readonly problems: RegistryProblem[]) {
    super(problems.map((p) => p.message).join("; "));
    this.name = "RetiredModelError";
  }
}

/** Refuse to start research when any pinned model is retired, retiring or an alias (AI-12). */
export function guardResearchStart(nowMs: number, registry: ModelSpec[] = MODEL_REGISTRY): void {
  const problems = checkRegistry(nowMs, registry);
  if (problems.length) throw new RetiredModelError(problems);
}

/** Dollar cost of a call from the response usage fields and the model's registry price (AI-68). */
export function costUsd(id: string, usage: Usage, registry: ModelSpec[] = MODEL_REGISTRY): number {
  const spec = specForId(id, registry);
  if (!spec) return 0;
  const inTok = Number(usage.input_tokens ?? 0) + Number(usage.cache_read_input_tokens ?? 0) + Number(usage.cache_creation_input_tokens ?? 0);
  const outTok = Number(usage.output_tokens ?? 0);
  return (inTok / 1_000_000) * spec.inPerMTok + (outTok / 1_000_000) * spec.outPerMTok;
}
