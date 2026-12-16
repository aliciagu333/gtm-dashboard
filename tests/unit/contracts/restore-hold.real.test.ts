// Contract restore-hold (D483): BP-13's real module (src/lib/suppression/restore-hold.ts) passes the
// same conformance suite as the fake, on a PGlite database and an in-memory Drive.
import { restoreHold } from "@/lib/suppression/restore-hold";
import { restoreHoldConformance } from "../../support/contracts/restore-hold";
import { openMemoryDb } from "../../support/db";
import { memoryDrive } from "../../support/backup";

restoreHoldConformance("real restore hold (BP-13)", async () => {
  const db = await openMemoryDb();
  const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  return { hold: restoreHold(memoryDrive().transport), db, ws, done: () => db.close() };
});
