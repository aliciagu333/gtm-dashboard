// CT-1/suppression (D184): the fake passes both suppression conformance suites. BP-05a adds
// suppression-check.real.test.ts and BP-11 adds suppression-write.real.test.ts.
import {
  createFakeSuppression,
  suppressionCheckConformance,
  suppressionWriteConformance,
} from "../../support/contracts/suppression";

suppressionCheckConformance("in-memory fake", async (seed) => {
  const s = createFakeSuppression();
  for (const { target, reason } of seed) await s.suppress("ws_1", target, reason);
  return s;
});

suppressionWriteConformance("in-memory fake", async () => {
  const s = createFakeSuppression();
  return { checker: s, suppressor: s };
});
