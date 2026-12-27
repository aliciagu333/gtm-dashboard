/** BP-24 (D571, D576): finishes a "Clear sample data" asked for on the last page: its database goes, and a founder gets one audit row. */
import type { Db } from "@/lib/db/open";
import { createModeSwitch } from "@/lib/auth/mode";
import { clearSampleData } from "@/lib/sample/workspace";
import { deleteSampleIdb } from "@/lib/sample/browser";
import { nowMs } from "@/lib/clock";

export async function finishSampleClear(o: { founder: boolean; email: string; db: Db; e2e: boolean }): Promise<void> {
  const modes = createModeSwitch({ mode: o.founder ? "connected" : "signed_out", session: o.founder ? { email: o.email, signedInAtMs: nowMs() } : null });
  modes.enterSample();
  await clearSampleData({ modes, realDb: o.founder ? o.db : null, idempotencyId: `sample.clear:${nowMs()}`, dropSampleDb: () => deleteSampleIdb(o.e2e) });
}
