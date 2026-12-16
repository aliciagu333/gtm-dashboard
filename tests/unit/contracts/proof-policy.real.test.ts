// CT-W/proof-policy (D203): BP-06's permission function (src/lib/research/proof-policy.ts) passes
// the same conformance suite as the fake.
import { proofPolicy } from "@/lib/research/proof-policy";
import { proofPolicyConformance } from "../../support/contracts/wave";

proofPolicyConformance("real proof policy (BP-06)", async () => proofPolicy);
