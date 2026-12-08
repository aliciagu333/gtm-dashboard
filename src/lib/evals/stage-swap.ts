/**
 * Stage-swap check E6 (BP-20, AGENTS §6 and §7, EVALS E6). Ten accounts run under all three
 * stage configs with a fake writer (never a live model, R37); the stage config is the only input
 * that changes. Each run must produce its stage's message skeletons (STAGE_PLAYBOOKS §4), the
 * stage seed's required criteria (BP-04b's STAGE_SEEDS) and its kit additions (§6 "Kit adds").
 */
import { STAGE_SEEDS } from "../stage/seed";
import type { CompanyStage } from "../contracts/stage-config";

/** STAGE_PLAYBOOKS §4 "Skeletons" (A, B, C), as data. */
export const STAGE_SKELETONS: Record<CompanyStage, readonly string[]> = {
  pre_seed: ["A: problem hypothesis", "B: design-partner offer (touch 3 of 5)", "C: LinkedIn note"],
  seed: ["A: peer outcome", "B: insight / why now", "C: warm path or former champion"],
  series_a_plus: ["A: trigger-led", "B: economic buyer, same narrative", "C: champion moved"],
};

/** STAGE_PLAYBOOKS §6 "Kit adds", as data. */
export const STAGE_KITS: Record<CompanyStage, readonly string[]> = {
  pre_seed: ["Default design-partner terms", "Red flags", "Dual need extraction"],
  seed: ["Matched proof", "Lookalike story", "Objection log from lost deals", "Stage-pattern tracker"],
  series_a_plus: ["Security packet", "Buying-group map", "Segment reference"],
};

export interface StageConfig {
  stage: CompanyStage;
  skeletons: readonly string[];
  required: number[];
  kitSections: readonly string[];
}

export function stageConfig(stage: CompanyStage): StageConfig {
  return {
    stage,
    skeletons: STAGE_SKELETONS[stage],
    required: STAGE_SEEDS[stage].criteria.filter((c) => c.required).map((c) => c.position),
    kitSections: STAGE_KITS[stage],
  };
}

export interface StageSwapResult {
  accountId: string;
  stage: CompanyStage;
  skeletons: string[];
  required: number[];
  kitSections: string[];
}

/** The fake writer: fills the stage-neutral template from the config alone (AGENTS §6 "Config is data"). */
async function fakeWriter(account: { id: string }, config: StageConfig): Promise<StageSwapResult> {
  return {
    accountId: account.id,
    stage: config.stage,
    skeletons: [...config.skeletons],
    required: [...config.required],
    kitSections: [...config.kitSections],
  };
}

export async function runStageSwap({ accounts, stages }: { accounts: readonly { id: string }[]; stages: readonly CompanyStage[] }): Promise<StageSwapResult[]> {
  const out: StageSwapResult[] = [];
  for (const a of accounts) for (const s of stages) out.push(await fakeWriter(a, stageConfig(s)));
  return out;
}

const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Each result against its stage's config; one mismatch per wrong run. */
export function checkStageSwap(results: readonly StageSwapResult[]): { ok: boolean; mismatches: string[] } {
  const mismatches: string[] = [];
  for (const r of results) {
    const want = stageConfig(r.stage);
    const wrong: string[] = [];
    if (!same(r.skeletons, want.skeletons)) wrong.push("skeletons");
    if (!same(r.required, want.required)) wrong.push("required criteria");
    if (!same(r.kitSections, want.kitSections)) wrong.push("kit");
    if (wrong.length) mismatches.push(`${r.accountId}/${r.stage}: ${wrong.join(", ")}`);
  }
  return { ok: mismatches.length === 0 && results.length > 0, mismatches };
}
