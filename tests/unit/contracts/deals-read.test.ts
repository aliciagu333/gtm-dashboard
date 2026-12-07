// Contracts wave CT-W (D203): the fake passes the deals-read conformance suite. The home prompt adds
// deals-read.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { dealsConformance, createFakeDeals } from "../../support/contracts/wave";

dealsConformance("in-memory fake", async (rows) => createFakeDeals(rows));
