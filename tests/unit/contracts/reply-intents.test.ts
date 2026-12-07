// Contracts wave CT-W (D203): the fake passes the reply-intents conformance suite. The home prompt adds
// reply-intents.real.test.ts running the same suite on its real module (registry.test.ts enforces it).
import { replyIntentsConformance, createFakeReplyIntents } from "../../support/contracts/wave";

replyIntentsConformance("in-memory fake", async (rows) => createFakeReplyIntents(rows));
