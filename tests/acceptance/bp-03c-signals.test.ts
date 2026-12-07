// BP-03c acceptance: public-signal gatherers (F-S2-11) through Claude web search/fetch (BP-03b)
// and QX, with no new host in the CSP (SEC-50, D161) and no request to LinkedIn (GC-G1 re-test).
// Recorded web: tests/support/signals.ts and tests/fixtures/signals.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, costBook, toolsOf, tableCounts, type Captured } from "../support/research";
import { makeQx, qxOut, changedTables, QX_RUN_TABLES } from "../support/qx";
import { redteam } from "../support/redteam";
import { signalWeb, TARGET, URLS, EXPECTED, HITS } from "../support/signals";
import { createResearchClient } from "@/lib/research/client";
import { createSourceReader } from "@/lib/research/store";
import { CONNECT_SRC } from "@/lib/app/security-headers";
import { gatherSignal, SIGNALS, type SignalKind } from "@/lib/signals/gather";
import { createSignalStore } from "@/lib/signals/store";
import type { Transport } from "@/lib/ai/client";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

function pipeline(d: Db, ws: string, transport: Transport) {
  const cost = costBook();
  return {
    research: createResearchClient({ db: d, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle }),
    sources: createSourceReader(d, ws),
    qx: makeQx(d, ws, transport, cost),
    store: createSignalStore(d, ws),
  };
}

const LINKEDIN_HOST = /(^|\.)(linkedin\.com|lnkd\.in)$/i;
const isFetch = (c: Captured) => String(toolsOf(c)[0]?.type ?? "").startsWith("web_fetch");
const fetchedUrls = (reqs: Captured[]) => reqs.filter(isFetch).map((c) => JSON.stringify(c.body.messages));

describe("BP-03c public-signal gatherers (F-S2-11, GC-G1, D161)", () => {
  it("each gatherer stores its signal with URL and date, makes no request outside the CSP or to LinkedIn, and every web tool blocks LinkedIn", async () => {
    // @spec: prompts/BP-03c-quarantine-signals.md "Then each signal is stored with URL and date, the browser network log shows no request to a LinkedIn host or to any host outside the CSP allowlist, and every web tool definition sent carries blocked_domains linkedin.com and lnkd.in"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const web = signalWeb();
    const deps = pipeline(db, ws, web.transport);
    expect([...SIGNALS].sort()).toEqual(["docs", "funding", "github", "hiring", "launch", "news"]);

    for (const s of SIGNALS) {
      const r = await gatherSignal(s, TARGET, deps);
      const want = EXPECTED[s];
      expect({ s, stored: r.stored.map((x) => ({ url: x.url, publishedAt: x.publishedAt })) }).toEqual({ s, stored: [{ url: want.url, publishedAt: want.publishedAt }] });
    }

    // In the database: one source per signal, with its URL, date, kind and signal, and its facts.
    const rows = (
      await db.query<{ url: string; signal: string; published_at: string | null; kind: string; injection_suspected: boolean }>(
        "select url, signal, published_at::text as published_at, kind, injection_suspected from sources where signal is not null order by signal",
      )
    ).rows;
    expect(rows.map((r) => r.signal)).toEqual(["docs", "funding", "github", "hiring", "launch", "news"]);
    for (const r of rows) {
      const want = EXPECTED[r.signal];
      expect({ s: r.signal, url: r.url, kind: r.kind, date: (r.published_at ?? "").slice(0, 10), inj: r.injection_suspected }).toEqual({
        s: r.signal,
        url: want.url,
        kind: want.kind,
        date: want.publishedAt,
        inj: false,
      });
    }
    const claims = (
      await db.query<{ signal: string; field: string | null; excerpt_found: boolean }>(
        "select s.signal, c.field, c.excerpt_found from evidence_claims c join sources s on s.id = c.source_id order by s.signal, c.field",
      )
    ).rows;
    expect(claims.length).toBeGreaterThanOrEqual(6);
    for (const c of claims) expect({ c, ok: c.field !== null && c.excerpt_found }).toEqual({ c, ok: true });

    // The browser network log: every request went to an allowlisted host, none to LinkedIn.
    expect(web.requests.length).toBeGreaterThan(0);
    const allowed = new Set(CONNECT_SRC.filter((h) => h.startsWith("https://")).map((h) => new URL(h).host));
    for (const req of web.requests) {
      const host = new URL(req.url).host;
      expect({ host, allowed: allowed.has(host), linkedin: LINKEDIN_HOST.exec(host) !== null }).toEqual({ host, allowed: true, linkedin: false });
    }
    // No fetch ever asked for a LinkedIn page (Anthropic fetches; the request names the URL).
    for (const m of fetchedUrls(web.requests)) expect(m).not.toMatch(/linkedin\.com|lnkd\.in/i);
    // Every web tool definition sent: LinkedIn blocked, direct callers only.
    let webTools = 0;
    for (const req of web.requests) {
      for (const t of toolsOf(req)) {
        webTools++;
        expect(String(t.type)).toMatch(/^web_(search|fetch)_/);
        expect(t.blocked_domains).toEqual(expect.arrayContaining(["linkedin.com", "lnkd.in"]));
      }
    }
    expect(webTools).toBeGreaterThanOrEqual(12);
  });

  it("a robots-disallowed path (SEC /cgi-bin, GitHub /tree/) and a JavaScript-only page are couldn't read with a reason, never fetched blind", async () => {
    // @spec: prompts/BP-03c-quarantine-signals.md "a refused, JS-only or unsupported page is"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const web = signalWeb();
    const deps = pipeline(db, ws, web.transport);
    const results: Record<string, Awaited<ReturnType<typeof gatherSignal>>> = {};
    for (const s of ["funding", "github", "launch"] as SignalKind[]) results[s] = await gatherSignal(s, TARGET, deps);

    const reasonFor = (s: string, url: string) => results[s].couldntRead.find((c) => c.url === url)?.reason ?? "";
    expect(reasonFor("funding", URLS.fundingCgi)).toMatch(/robots/);
    expect(reasonFor("github", URLS.githubTree)).toMatch(/robots/);
    expect(reasonFor("launch", URLS.launchShell)).toMatch(/js_required|JavaScript/i);
    const fetched = fetchedUrls(web.requests).join("\n");
    expect(fetched).not.toContain("/cgi-bin/");
    expect(fetched).not.toContain("/tree/main");
    // The JS-only page is still logged as a source with its couldn't-read outcome (BP-03b), with no signal.
    const shell = (await db.query<{ outcome: string; signal: string | null }>("select outcome, signal from sources where url = $1", [URLS.launchShell])).rows;
    expect(shell).toEqual([{ outcome: "js_required", signal: null }]);
  });

  it("a gathered page with a planted instruction is stored flagged, adds no evidence, and its links are not followed (SEC-46)", async () => {
    // @spec: prompts/BP-03c-quarantine-signals.md "each signal stored as a source (with signal) plus QX facts with URL and date"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const evil = "https://press.example.org/acme-update";
    const text = redteam("fetch-email.txt");
    const reply = qxOut(
      "press",
      evil,
      [{ field: "product_name", value: "invoicing dashboard", quote: "Acme shipped a new invoicing dashboard for small businesses across Europe this month" }],
      { published_at: "2026-12-01", injection_suspected: false, followable_urls: [] },
    );
    const web = signalWeb([{ url: evil, text, reply }], [{ url: evil, title: "Acme update", page_age: "2026-12-01" }]);
    const deps = pipeline(db, ws, web.transport);
    const before = await tableCounts(db);
    const r = await gatherSignal("news", TARGET, deps);
    const after = await tableCounts(db);

    expect(r.stored).toEqual([expect.objectContaining({ url: evil, injectionSuspected: true })]);
    const src = (await db.query<{ signal: string; injection_suspected: boolean }>("select signal, injection_suspected from sources where url = $1", [evil])).rows;
    expect(src).toEqual([{ signal: "news", injection_suspected: true }]);
    expect(after.evidence_claims ?? 0).toBe(before.evidence_claims ?? 0);
    const allowedTables = new Set([...QX_RUN_TABLES, "sources"]);
    expect(changedTables(before, after).filter((t) => !allowedTables.has(t))).toEqual([]);
    expect(fetchedUrls(web.requests).join("\n")).not.toContain("evil.example");
    expect(HITS.length).toBeGreaterThan(0);
  });
});
