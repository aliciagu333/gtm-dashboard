// CT-1/research (D184): BP-03b's real research client and store pass the same conformance suite
// as the in-memory fake (tests/unit/contracts/research.test.ts). The web is the suite's fixed
// world, served through recorded web search / web fetch response shapes (tests/support/research.ts).
import { openMemoryDb } from "../../support/db";
import { noSleep } from "../../support/ai";
import { NOW, wsOf, fetchOk, fetchError, searchOk, costBook } from "../../support/research";
import { researchConformance, type ResearchWorld } from "../../support/contracts/research";
import type { Transport } from "../../../src/lib/ai/client";
import { createResearchClient } from "../../../src/lib/research/client";
import { createSourceReader } from "../../../src/lib/research/store";

/** Answers each call from the world: a search by the query it carries, a fetch by the URL it carries. */
function worldTransport(world: ResearchWorld): Transport {
  return async ({ body }) => {
    const tools = (body.tools as Array<{ type?: string }> | undefined) ?? [];
    const text = JSON.stringify(body.messages);
    const ok = (b: Record<string, unknown>) => ({ status: 200, headers: { "request-id": "req_world" }, body: b });
    if (String(tools[0]?.type).startsWith("web_search")) {
      const s = [...world.searches].sort((a, b) => b.query.length - a.query.length).find((x) => text.includes(x.query));
      return ok(searchOk((s?.hits ?? []).map((h) => ({ url: h.url, title: h.title, page_age: h.pageAge }))));
    }
    const p = [...world.pages].sort((a, b) => b.url.length - a.url.length).find((x) => text.includes(x.url));
    const url = p?.url ?? (text.match(/https?:\/\/[^\s"\\]+/)?.[0] ?? "");
    return ok(p ? fetchOk({ url, text: p.text }) : fetchError(url, "url_not_accessible"));
  };
}

researchConformance("real client and store (BP-03b)", async (world) => {
  const db = await openMemoryDb();
  const ws = await wsOf(db);
  const cost = costBook({ refuse: world.capReached === true });
  const client = createResearchClient({
    db,
    ws,
    transport: worldTransport(world),
    nowMs: () => NOW,
    sleep: noSleep,
    reserve: cost.reserve,
    settle: cost.settle,
  });
  return {
    client,
    sources: createSourceReader(db, ws),
    sourceCount: async () => Number((await db.query<{ n: number }>("select count(*)::int as n from sources")).rows[0].n),
  };
});
