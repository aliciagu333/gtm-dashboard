// CT-W/learning-canary (D203): BP-19's real canary (src/lib/learning/canary.ts, table
// learning_canaries) passes the same conformance suite as the fake.
import { createLearningCanary } from "@/lib/learning/canary";
import { canaryConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";

canaryConformance("real canary (BP-19)", async () => createLearningCanary(await openMemoryDb()));
