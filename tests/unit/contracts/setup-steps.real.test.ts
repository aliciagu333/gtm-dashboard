// CT-1/setup-steps (D184): BP-04a's real step registry (src/lib/setup/registry.ts) passes the
// same conformance suite as the in-memory fake (tests/unit/contracts/setup-steps.test.ts).
import { createSetupRegistry } from "../../../src/lib/setup/registry";
import { setupStepsConformance } from "../../support/contracts/setup-steps";

setupStepsConformance("real registry (BP-04a)", async () => createSetupRegistry());
