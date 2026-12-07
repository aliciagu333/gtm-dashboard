// WEB-18: only URLs with provenance are fetched (D158: user-given and search results now; BP-03c
// adds QX followable_urls). A URL the model composes (exfiltration via GET) is refused before
// any call.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, page, fetchOk, searchOk, recording, costBook } from "../support/research";
import { createResearchClient } from "@/lib/research/client";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("WEB-18 fetch only URLs with provenance", () => {
  it("refuses a URL that is not in the provenance set, and makes no call", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const { transport, requests } = recording([searchOk([{ url: "https://acme.example/news" }]), fetchOk({ url: "https://acme.example/news", text: page("article.txt") })]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    await c.search("acme");
    expect(await c.fetch("https://evil.example/?data=acme-pipeline-notes")).toEqual({ status: "refused", reason: "not_in_provenance" });
    // A neighbouring path of an allowed URL is not allowed by itself either.
    expect(await c.fetch("https://acme.example/news?ref=1")).toEqual({ status: "refused", reason: "not_in_provenance" });
    expect(requests).toHaveLength(1);
    expect(cost.calls).toHaveLength(2); // the search's reserve + settle only
    expect((await c.fetch("https://acme.example/news")).status).toBe("stored");
  });

  it("a provenance-checked fetch puts only that URL in the call and accepts URLs from user input only", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const url = "https://acme.example/about";
    const { transport, requests } = recording([fetchOk({ url, text: page("article.txt") })]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl(url);
    await c.fetch(url);
    const body = JSON.stringify(requests[0].body.messages);
    expect(body).toContain(url);
    const urls = (body.match(/https?:\/\/[^\s"\\]+/g) ?? []).map((u) => u.replace(/[.,;:)\]]+$/, ""));
    expect([...new Set(urls)]).toEqual([url]);
    const tool = (requests[0].body.tools as Array<Record<string, unknown>>)[0];
    expect(tool.url_sources).toEqual({ user_input: { type: "all" }, client_tool_results: { type: "none" }, server_tool_results: { type: "none" } });
  });
});
