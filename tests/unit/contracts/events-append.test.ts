// Contracts wave CT-W (D203): the fake passes the events-append conformance suite. The home prompt adds
// events-append.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { eventLogConformance, createFakeEventLog } from "../../support/contracts/wave";

eventLogConformance("in-memory fake", async () => createFakeEventLog());
