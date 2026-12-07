// CT-1/stage-config (D184): BP-04b's real reader (src/lib/stage/config.ts) over its seed data
// passes the same conformance suite as the fake. The suite names its workspace "ws_1"; the
// adapter maps it to the real workspace id in a fresh in-memory database.
import { createStageConfigReader } from "@/lib/stage/config";
import { pickTraction } from "@/lib/stage/actions";
import { stageConfigConformance } from "../../support/contracts/stage-config";
import { openMemoryDb } from "../../support/db";
import { idem, ownerCtx } from "../../support/stage";

const TRACTION_FOR = { pre_seed: "no_customers", seed: "customers_1_30", series_a_plus: "repeatable" } as const;

stageConfigConformance("real reader (BP-04b)", async (ws, stage) => {
  const db = await openMemoryDb();
  const ctx = await ownerCtx(db);
  if (stage) {
    const r = await pickTraction(db, ctx, { traction: TRACTION_FOR[stage], idempotencyId: idem("stage") });
    if (!r.ok) throw new Error(`could not seed ${stage}: ${r.message}`);
  }
  const real = createStageConfigReader(db);
  return { active: (w: string) => real.active(w === ws ? ctx.ws : w) };
});
