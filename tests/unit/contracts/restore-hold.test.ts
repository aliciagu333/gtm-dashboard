// Contract restore-hold (D483): the fake passes the conformance suite. BP-13 adds
// restore-hold.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { restoreHoldConformance, createFakeRestoreHold } from "../../support/contracts/restore-hold";

restoreHoldConformance("in-memory fake", async () => ({ hold: createFakeRestoreHold(), db: {} as never, ws: "ws_1" }));
