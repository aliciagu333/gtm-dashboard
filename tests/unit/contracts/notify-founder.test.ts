// Contracts wave CT-W (D203): the fake passes the notify-founder conformance suite. The home prompt adds
// notify-founder.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { notifierConformance, createFakeNotifier } from "../../support/contracts/wave";

notifierConformance("in-memory fake", async () => createFakeNotifier());
