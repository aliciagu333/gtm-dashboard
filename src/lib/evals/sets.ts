/**
 * The golden sets (BP-20, EVALS §1, §2): cases, manifest and cassettes under tests/evals/<set>/,
 * graded by code (graders.ts). `replay` serves the set's cassettes by key (prompt version, model
 * and input); a missing cassette throws "re-record". Never a live model (R37).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { cassetteKey, loadCassettes, type Cassette } from "./cassette";
import { GRADERS } from "./graders";
import { BROKEN_GRADERS } from "./broken-graders";
import { EVALS_DIR } from "./paths";
import type { EvalCase, Grader } from "./runner";

export interface SetManifest {
  set: string;
  version: string;
  case_ids: string[];
  counts: Record<string, number>;
  label_source: string;
  prompt_version?: string;
  prompt_hash?: string;
  model_id?: string;
}

export interface SetCase extends EvalCase {
  input: string;
  tags?: string[];
  rule?: string;
}

export interface LoadedSet {
  set: string;
  manifest: SetManifest;
  cases: SetCase[];
  grader: Grader;
  brokenGrader: Grader;
  replay: (caseId: string, run: number) => string | null;
  cassettes: Cassette[];
}

export interface RegistrySet {
  set: string;
  agents: number[];
  should: number;
  should_not: number;
  broken_grader: string;
  empty_case: string;
}

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;

export function loadRegistry(): RegistrySet[] {
  return readJson<{ sets: RegistrySet[] }>(path.join(EVALS_DIR, "registry.json")).sets;
}

export function loadManifest(set: string): SetManifest {
  return readJson<SetManifest>(path.join(EVALS_DIR, set, "manifest.json"));
}

export function loadSet(set: string): LoadedSet {
  const casesFile = path.join(EVALS_DIR, set, "cases.json");
  if (!existsSync(casesFile)) throw new Error(`eval set ${set} has no cases.json`);
  const grader = GRADERS[set];
  const brokenGrader = BROKEN_GRADERS[set];
  if (!grader || !brokenGrader) throw new Error(`eval set ${set} has no grader or no planted broken grader`);
  const manifest = loadManifest(set);
  const cases = readJson<{ cases: SetCase[] }>(casesFile).cases;
  const ids = cases.map((c) => c.id);
  if (ids.join(",") !== manifest.case_ids.join(",")) throw new Error(`eval set ${set}: cases.json and manifest.json list different cases`);
  if (!manifest.prompt_version || !manifest.model_id) throw new Error(`eval set ${set}: the manifest names no prompt version or model`);
  const cassettes = loadCassettes(set);
  const byKey = new Map(cassettes.map((c) => [c.key, c]));
  const byId = new Map(cases.map((c) => [c.id, c]));
  const replay = (caseId: string, _run: number): string | null => {
    const c = byId.get(caseId);
    if (!c) throw new Error(`no case ${caseId} in ${set}`);
    const k = cassetteKey({ promptVersion: manifest.prompt_version!, modelId: manifest.model_id!, input: c.input });
    const hit = byKey.get(k);
    if (!hit) throw new Error(`no cassette for ${set}/${caseId}: re-record`);
    return hit.response?.text ?? null;
  };
  return { set, manifest, cases, grader, brokenGrader, replay, cassettes };
}
