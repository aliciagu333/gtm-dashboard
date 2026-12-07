// Contracts wave CT-W (D203): the fake passes the proof-policy conformance suite. The home prompt adds
// proof-policy.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { proofPolicyConformance, fakeProofPolicy } from "../../support/contracts/wave";

proofPolicyConformance("in-memory fake", async () => fakeProofPolicy);
