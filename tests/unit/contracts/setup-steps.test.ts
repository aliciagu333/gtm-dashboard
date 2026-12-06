// CT-1/setup-steps (D184): the fake passes the contract's conformance suite. BP-04a adds
// setup-steps.real.test.ts running the same suite against its real registry factory.
import { createFakeSetupRegistry, setupStepsConformance } from "../../support/contracts/setup-steps";

setupStepsConformance("in-memory fake", async () => createFakeSetupRegistry());
