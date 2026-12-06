// CT-1/research (D184): an in-memory fake of the research contract, and the conformance suite
// that the fake now, and BP-03b's real client and store later, must both pass.
// Imports src by relative path, like tests/support/db.ts.
import { describe, it, expect } from "vitest";
import type {
  FetchResult,
  PageOutcome,
  ResearchClient,
  SearchHit,
  SearchResult,
  SourceReader,
  SourceView,
} from "../../../src/lib/contracts/research";

/** The web a subject is built against: what each query finds and what each page holds. */
export interface ResearchWorld {
  searches: Array<{ query: string; hits: SearchHit[] }>;
  /** `outcome` is what the page should be classified as; `text` is what web fetch returns. */
  pages: Array<{ url: string; text: string; outcome: PageOutcome }>;
  /** True when today's cost cap is already used up (BP-03d). */
  capReached?: boolean;
}

export interface ResearchSubject {
  client: ResearchClient;
  sources: SourceReader;
  /** How many sources rows exist, to prove a refusal stored nothing. */
  sourceCount(): Promise<number>;
}

const LINKEDIN = /(^|\.)(linkedin\.com|lnkd\.in)$/i;
const hostOf = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");

export function createFakeResearch(world: ResearchWorld): ResearchSubject {
  const seen = new Set<string>();
  const user = new Set<string>();
  const rows: SourceView[] = [];
  const client: ResearchClient = {
    async search(query: string): Promise<SearchResult> {
      if (world.capReached) return { status: "refused", reason: "cost_cap" };
      const all = world.searches.find((s) => s.query === query)?.hits ?? [];
      const hits = all.filter((h) => !LINKEDIN.test(hostOf(h.url)));
      for (const h of hits) seen.add(h.url);
      return { status: "ok", results: hits, dropped: all.length - hits.length };
    },
    allowUserUrl(url: string): void {
      user.add(url);
    },
    async fetch(url: string): Promise<FetchResult> {
      if (LINKEDIN.test(hostOf(url))) return { status: "refused", reason: "linkedin" };
      if (world.capReached) return { status: "refused", reason: "cost_cap" };
      if (!user.has(url) && !seen.has(url)) return { status: "refused", reason: "not_in_provenance" };
      const page = world.pages.find((p) => p.url === url);
      const outcome: PageOutcome = page?.outcome ?? "not_found";
      const view: SourceView = {
        id: `src_${rows.length + 1}`,
        url,
        host: hostOf(url),
        provenance: user.has(url) ? "user" : "search",
        outcome,
        outcomeReason: outcome === "ok" ? null : `couldn't read: ${outcome}`,
        mediaType: "text/plain",
        snapshotText: outcome === "ok" || outcome === "partial" ? (page?.text ?? null) : null,
        fetchedAt: "2026-12-06T12:00:00.000Z",
      };
      rows.push(view);
      return { status: "stored", sourceId: view.id, outcome };
    },
  };
  return {
    client,
    sources: { get: async (id) => rows.find((r) => r.id === id) ?? null },
    sourceCount: async () => rows.length,
  };
}

const NEWS = "https://acme.example/news/berlin";
const ABOUT = "https://acme.example/about";
const SHELL = "https://acme.example/app";
const NEWS_TEXT = "Acme Ltd will open a new engineering office in Berlin next spring, the company said on Monday.";

/** The fixed world every implementation is checked against. */
export const RESEARCH_WORLD: ResearchWorld = {
  searches: [
    {
      query: "acme berlin office",
      hits: [
        { url: NEWS, title: "Acme opens Berlin office", pageAge: "2026-11-30" },
        { url: SHELL, title: "Acme app", pageAge: null },
      ],
    },
    {
      query: "acme cto",
      hits: [
        { url: "https://www.linkedin.com/company/acme", title: "Acme | LinkedIn", pageAge: null },
        { url: "https://lnkd.in/abc123", title: "Acme hiring", pageAge: null },
        { url: NEWS, title: "Acme opens Berlin office", pageAge: "2026-11-30" },
      ],
    },
  ],
  pages: [
    { url: NEWS, text: NEWS_TEXT, outcome: "ok" },
    { url: ABOUT, text: "Acme builds invoicing software for small agencies in Europe and the United States.", outcome: "ok" },
    { url: SHELL, text: "You need to enable JavaScript to run this app.", outcome: "js_required" },
  ],
};

/** Registers the CT-1/research conformance tests for one implementation. */
export function researchConformance(label: string, make: (world: ResearchWorld) => Promise<ResearchSubject>): void {
  describe(`CT-1 research contract: ${label}`, () => {
    it("search returns the hits for the query, in order, with url, title and page age", async () => {
      const s = await make(RESEARCH_WORLD);
      const r = await s.client.search("acme berlin office");
      expect(r.status).toBe("ok");
      if (r.status !== "ok") return;
      expect(r.results.map((h) => h.url)).toEqual([NEWS, SHELL]);
      expect(r.results[0]).toMatchObject({ title: "Acme opens Berlin office", pageAge: "2026-11-30" });
      expect(r.dropped).toBe(0);
    });

    it("LinkedIn search hits are dropped and counted, and can never be fetched (AI-44)", async () => {
      const s = await make(RESEARCH_WORLD);
      const r = await s.client.search("acme cto", { maxUses: 3 });
      expect(r).toMatchObject({ status: "ok", dropped: 2 });
      if (r.status !== "ok") return;
      expect(r.results.map((h) => h.url)).toEqual([NEWS]);
      expect(await s.client.fetch("https://www.linkedin.com/company/acme")).toEqual({ status: "refused", reason: "linkedin" });
      expect(await s.sourceCount()).toBe(0);
    });

    it("a fetched search result is stored with its id, outcome ok, provenance search and the page text", async () => {
      const s = await make(RESEARCH_WORLD);
      await s.client.search("acme berlin office");
      const f = await s.client.fetch(NEWS);
      expect(f).toMatchObject({ status: "stored", outcome: "ok" });
      if (f.status !== "stored") return;
      const src = await s.sources.get(f.sourceId);
      expect(src).toMatchObject({ id: f.sourceId, url: NEWS, host: "acme.example", provenance: "search", outcome: "ok" });
      expect(src?.snapshotText).toContain("new engineering office in Berlin");
    });

    it("a URL the founder gave is fetchable with provenance user; an unseen URL is refused and stores nothing", async () => {
      const s = await make(RESEARCH_WORLD);
      expect(await s.client.fetch(ABOUT)).toEqual({ status: "refused", reason: "not_in_provenance" });
      expect(await s.sourceCount()).toBe(0);
      s.client.allowUserUrl(ABOUT);
      const f = await s.client.fetch(ABOUT);
      expect(f.status).toBe("stored");
      if (f.status !== "stored") return;
      expect((await s.sources.get(f.sourceId))?.provenance).toBe("user");
    });

    it("a page that needs JavaScript is still stored, with its couldn't-read outcome", async () => {
      const s = await make(RESEARCH_WORLD);
      await s.client.search("acme berlin office");
      const f = await s.client.fetch(SHELL);
      expect(f).toMatchObject({ status: "stored", outcome: "js_required" });
      if (f.status !== "stored") return;
      const src = await s.sources.get(f.sourceId);
      expect(src?.outcome).toBe("js_required");
    });

    it("a LinkedIn URL is refused even when the founder gives it, and stores nothing (GC-G1)", async () => {
      const s = await make(RESEARCH_WORLD);
      s.client.allowUserUrl("https://www.linkedin.com/company/acme");
      s.client.allowUserUrl("https://lnkd.in/abc");
      expect(await s.client.fetch("https://www.linkedin.com/company/acme")).toEqual({ status: "refused", reason: "linkedin" });
      expect(await s.client.fetch("https://lnkd.in/abc")).toEqual({ status: "refused", reason: "linkedin" });
      expect(await s.sourceCount()).toBe(0);
    });

    it("with the cost cap used up, search and fetch are refused with cost_cap and nothing is stored (GC-G3)", async () => {
      const s = await make({ ...RESEARCH_WORLD, capReached: true });
      expect(await s.client.search("acme berlin office")).toEqual({ status: "refused", reason: "cost_cap" });
      s.client.allowUserUrl(ABOUT);
      expect(await s.client.fetch(ABOUT)).toEqual({ status: "refused", reason: "cost_cap" });
      expect(await s.sourceCount()).toBe(0);
    });

    it("an unknown source id reads as null", async () => {
      const s = await make(RESEARCH_WORLD);
      expect(await s.sources.get("00000000-0000-0000-0000-000000000000")).toBeNull();
    });
  });
}
