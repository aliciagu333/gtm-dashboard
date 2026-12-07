// Contracts wave CT-W (D203): the fake passes the send-gate conformance suite. The home prompt adds
// send-gate.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { sendGateConformance, createFakeSendGate } from "../../support/contracts/wave";

sendGateConformance("in-memory fake", async (o) => createFakeSendGate(o));
