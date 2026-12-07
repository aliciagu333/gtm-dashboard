// Contracts wave CT-W (D203): the fake passes the approvals-read conformance suite. The home prompt adds
// approvals-read.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { approvalsConformance, createFakeApprovals } from "../../support/contracts/wave";

approvalsConformance("in-memory fake", async (seed) => createFakeApprovals(seed));
