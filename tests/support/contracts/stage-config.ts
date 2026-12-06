// CT-1/stage-config (D172): an in-memory fake of the active stage config view and the
// conformance suite that the fake now, and BP-04b's real reader later, must both pass.
// Defaults checked here are AGENTS §4 (required criteria, search / fetch budgets).
import { describe, it, expect } from "vitest";
import type { CompanyStage, StageConfigReader, StageConfigView } from "../../../src/lib/contracts/stage-config";

/** AGENTS §4 defaults: required criteria and search / fetch budget per stage. */
export const STAGE_DEFAULTS: Record<CompanyStage, { required: number[]; searchBudget: number; fetchBudget: number }> = {
  pre_seed: { required: [1, 4, 6], searchBudget: 8, fetchBudget: 20 },
  seed: { required: [1, 6], searchBudget: 6, fetchBudget: 15 },
  series_a_plus: { required: [1, 9], searchBudget: 8, fetchBudget: 25 },
};

export function fakeStageConfig(stage: CompanyStage, version = 1): StageConfigView {
  const d = STAGE_DEFAULTS[stage];
  return {
    stage,
    version,
    criteria: Array.from({ length: 10 }, (_, i) => ({
      position: i + 1,
      label: `Criterion ${i + 1}`,
      required: d.required.includes(i + 1),
      freshnessDays: 180,
    })),
    searchBudget: d.searchBudget,
    fetchBudget: d.fetchBudget,
  };
}

/** A reader over a map the test fills in, as BP-04b's step 3 would. */
export function createFakeStageConfigReader(byWs: Map<string, StageConfigView>): StageConfigReader {
  return { active: async (ws) => byWs.get(ws) ?? null };
}

/**
 * Registers the CT-1/stage-config conformance tests. `make` returns a reader for a workspace
 * whose founder answered setup step 3 with `stage` (or has not answered it, when null).
 */
export function stageConfigConformance(
  label: string,
  make: (ws: string, stage: CompanyStage | null) => Promise<StageConfigReader>,
): void {
  describe(`CT-1 stage-config contract: ${label}`, () => {
    it("before setup step 3 there is no active config", async () => {
      expect(await (await make("ws_1", null)).active("ws_1")).toBeNull();
    });

    for (const stage of ["pre_seed", "seed", "series_a_plus"] as const) {
      it(`${stage}: exactly 10 criteria in position order, each with a label and a freshness window`, async () => {
        const c = await (await make("ws_1", stage)).active("ws_1");
        expect(c?.stage).toBe(stage);
        expect(c?.version).toBeGreaterThanOrEqual(1);
        expect(c?.criteria.map((x) => x.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        for (const x of c?.criteria ?? []) {
          expect(x.label.trim().length).toBeGreaterThan(0);
          expect(x.freshnessDays).toBeGreaterThan(0);
        }
      });

      it(`${stage}: the default required criteria and budgets are AGENTS §4's`, async () => {
        const c = await (await make("ws_1", stage)).active("ws_1");
        const d = STAGE_DEFAULTS[stage];
        expect(c?.criteria.filter((x) => x.required).map((x) => x.position)).toEqual(d.required);
        expect({ search: c?.searchBudget, fetch: c?.fetchBudget }).toEqual({ search: d.searchBudget, fetch: d.fetchBudget });
      });
    }
  });
}
