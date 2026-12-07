// Contracts wave CT-W (D203): the fake passes the draft-input conformance suite. The home prompt adds
// draft-input.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { draftInputConformance, createFakeDraftInput } from "../../support/contracts/wave";

draftInputConformance("in-memory fake", async (byAccount) => createFakeDraftInput(byAccount));
