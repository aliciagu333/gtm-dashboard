// Contracts wave CT-W (D203): the fake passes the legal-identity-read conformance suite. The home prompt adds
// legal-identity-read.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { legalIdentityConformance, createFakeLegalIdentity } from "../../support/contracts/wave";

legalIdentityConformance("in-memory fake", async (byWs) => createFakeLegalIdentity(byWs));
