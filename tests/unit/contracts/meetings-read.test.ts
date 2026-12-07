// Contracts wave CT-W (D203): the fake passes the meetings-read conformance suite. The home prompt adds
// meetings-read.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { meetingsConformance, createFakeMeetings } from "../../support/contracts/wave";

meetingsConformance("in-memory fake", async (rows) => createFakeMeetings(rows));
