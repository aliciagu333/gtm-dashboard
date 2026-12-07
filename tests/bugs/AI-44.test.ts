// AI-44: LinkedIn-derived data never gets in: a denylist on the registrable domain (linkedin.com,
// lnkd.in) after punycode/IDNA normalisation, applied to the final URL after redirects, and
// LinkedIn search results are dropped.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, page, fetchOk, searchOk, recording, costBook } from "../support/research";
import { isBlockedUrl, hostOf, BLOCKED_DOMAINS } from "@/lib/research/denylist";
import { createResearchClient } from "@/lib/research/client";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("AI-44 LinkedIn is blocked at the fetch layer", () => {
  it("blocks linkedin.com and lnkd.in on the registrable domain after normalisation", () => {
    expect([...BLOCKED_DOMAINS].sort()).toEqual(["linkedin.com", "lnkd.in"]);
    for (const u of [
      "https://www.linkedin.com/company/acme",
      "https://uk.linkedin.com/in/dana",
      "HTTPS://LNKD.IN/abc",
      "https://www.linkedin.com./in/dana", // trailing dot
      "https://ｗｗｗ.ｌｉｎｋｅｄｉｎ.com/in/dana", // full-width letters map to ASCII
    ]) {
      expect({ u, blocked: isBlockedUrl(u) }).toEqual({ u, blocked: true });
    }
    for (const u of ["https://linkedin.com.evil.example/x", "https://notlinkedin.com/x", "https://acme.example/linkedin.com"]) {
      expect({ u, blocked: isBlockedUrl(u) }).toEqual({ u, blocked: false });
    }
    expect(hostOf("https://WWW.Example.COM/a")).toBe("example.com");
    expect(hostOf("https://uk.linkedin.com/in/x")).toBe("linkedin.com");
  });

  it("a URL that redirects to linkedin.com is aborted and no snapshot is stored", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const short = "https://short.example/acme-team";
    const { transport } = recording([fetchOk({ url: short, finalUrl: "https://www.linkedin.com/company/acme/people", text: page("article.txt") })]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl(short);
    const r = await c.fetch(short);
    expect(r).toEqual({ status: "refused", reason: "linkedin" });
    const n = await db.query<{ n: number }>("select count(*)::int as n from sources");
    expect(n.rows[0].n).toBe(0);
  });

  it("drops search results whose URL is LinkedIn", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const { transport } = recording([searchOk([{ url: "https://lnkd.in/x" }, { url: "https://acme.example/" }])]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    const s = await c.search("acme");
    expect(s.status === "ok" ? s.results.map((h) => h.url) : null).toEqual(["https://acme.example/"]);
  });
});
