/**
 * In-browser fake web and model for first value (BP-10). Used ONLY when Playwright set
 * window.__GTM_E2E__ (never in normal use). It replays the scripted Lane benchmark fixture
 * (tests/first_value/fixtures/lane, D432) through the CT-1 research contract and a fake Messages
 * API, with a short pause per call so the cards visibly arrive one at a time. Variants:
 *   three    the fixture as recorded: 3 accounts
 *   two      two candidate pages are gone, so only 2 accounts are found
 *   blocked  the founder's own site blocks automated readers
 */
import type { FetchResult, PageOutcome, ResearchClient, SearchHit, SourceReader, SourceView } from "@/lib/contracts/research";
import type { Transport } from "@/lib/ai/client";
import lane from "./first-value-lane.json";

export const FAKE_FIRST_VALUE_SITE = "https://docs.getonlane.com";
export type FakeFirstValueVariant = "three" | "two" | "blocked";

interface LaneFixture {
  world: { searches: Array<{ query: string; hits: SearchHit[] }>; pages: Array<{ url: string; text: string; outcome: PageOutcome }> };
  model: Array<{ match: string; response: unknown }>;
}

const LINKEDIN = /(^|\.)(linkedin\.com|lnkd\.in)$/i;
const hostOf = (url: string): string => new URL(url).hostname.toLowerCase().replace(/^www\./, "");

export function fakeFirstValueWeb(variant: FakeFirstValueVariant, pauseMs = 120): { research: ResearchClient; sources: SourceReader; transport: Transport } {
  const fx = lane as LaneFixture;
  const pause = () => new Promise<void>((r) => setTimeout(r, pauseMs));
  const pages = fx.world.pages.map((p) => ({ ...p }));
  if (variant === "blocked") {
    const site = pages.find((p) => p.url === FAKE_FIRST_VALUE_SITE);
    if (site) Object.assign(site, { outcome: "blocked" as PageOutcome, text: "" });
  }
  if (variant === "two") {
    // Keep the first two readable candidates; the rest are gone.
    let kept = 0;
    for (const p of pages) {
      if (p.url === FAKE_FIRST_VALUE_SITE || p.outcome !== "ok") continue;
      if (kept < 2) kept++;
      else Object.assign(p, { outcome: "not_found" as PageOutcome, text: "" });
    }
  }
  const seen = new Set<string>();
  const user = new Set<string>();
  const rows: SourceView[] = [];
  const research: ResearchClient = {
    async search(query) {
      await pause();
      const hits = (fx.world.searches.find((s) => s.query === query)?.hits ?? []).filter((h) => !LINKEDIN.test(hostOf(h.url)));
      for (const h of hits) seen.add(h.url);
      return { status: "ok", results: hits, dropped: 0 };
    },
    allowUserUrl(url) {
      user.add(url);
    },
    async fetch(url): Promise<FetchResult> {
      if (LINKEDIN.test(hostOf(url))) return { status: "refused", reason: "linkedin" };
      if (!user.has(url) && !seen.has(url)) return { status: "refused", reason: "not_in_provenance" };
      await pause();
      const page = pages.find((p) => p.url === url);
      const outcome: PageOutcome = page?.outcome ?? "not_found";
      const view: SourceView = {
        id: `src_fv_${rows.length + 1}`,
        url,
        host: hostOf(url),
        provenance: user.has(url) ? "user" : "search",
        outcome,
        outcomeReason: outcome === "ok" ? null : `couldn't read: ${outcome}`,
        mediaType: "text/plain",
        snapshotText: outcome === "ok" ? (page?.text ?? null) : null,
        fetchedAt: "2026-12-08T12:00:00.000Z",
      };
      rows.push(view);
      return { status: "stored", sourceId: view.id, outcome };
    },
  };
  const sources: SourceReader = { get: async (id) => rows.find((r) => r.id === id) ?? null };
  const used = new Set<number>();
  const transport: Transport = async (req): ReturnType<Transport> => {
    await pause();
    const body = JSON.stringify(req.body);
    const i = fx.model.findIndex((m, k) => !used.has(k) && body.includes(m.match));
    if (i < 0) return { status: 500, headers: {}, body: { type: "error", error: { type: "api_error", message: "no scripted reply for this request" } } };
    used.add(i);
    return { status: 200, headers: { "request-id": `req_fake_fv_${i}` }, body: fx.model[i].response };
  };
  return { research, sources, transport };
}
