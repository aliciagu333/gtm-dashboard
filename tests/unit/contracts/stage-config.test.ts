// CT-1/stage-config (D184): the fake passes the contract's conformance suite. BP-04b adds
// stage-config.real.test.ts running the same suite against its real reader and seed data.
import type { StageConfigView } from "@/lib/contracts/stage-config";
import { createFakeStageConfigReader, fakeStageConfig, stageConfigConformance } from "../../support/contracts/stage-config";

stageConfigConformance("in-memory fake", async (ws, stage) => {
  const byWs = new Map<string, StageConfigView>();
  if (stage) byWs.set(ws, fakeStageConfig(stage));
  return createFakeStageConfigReader(byWs);
});
