// CT-1/research (D172): the fake passes the contract's conformance suite. BP-03b adds
// research.real.test.ts running the same suite against createResearchClient and its store.
import { createFakeResearch, researchConformance } from "../../support/contracts/research";

researchConformance("in-memory fake", async (world) => createFakeResearch(world));
