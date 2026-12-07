// Contracts wave CT-W (D203): the fake passes the learning-canary conformance suite. The home prompt adds
// learning-canary.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { canaryConformance, createFakeCanary } from "../../support/contracts/wave";

canaryConformance("in-memory fake", async () => createFakeCanary());
