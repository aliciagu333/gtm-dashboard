// CT-1/qx (D184): BP-03c's real quarantined extractor passes the same conformance suite as the
// in-memory fake (tests/unit/contracts/qx.test.ts). The model is a scripted transport.
import { openMemoryDb } from "../../support/db";
import { wsOf } from "../../support/research";
import { qxScripted, makeQx } from "../../support/qx";
import { qxConformance } from "../../support/contracts/qx";

qxConformance("real QX (BP-03c)", async (replies) => {
  const db = await openMemoryDb();
  const ws = await wsOf(db);
  return makeQx(db, ws, qxScripted(replies).transport);
});
