// The fixed web for BP-03c public-signal gatherer tests (F-S2-11, D161). One transport answers
// every call the browser makes: a web search returns every hit below (each gatherer keeps only the
// URLs its signal allows), a web fetch returns the fixture page for its URL, and a tool-less call
// (QX) returns the scripted extraction for the page text it carries. Quotes are copied verbatim
// from tests/fixtures/signals. Imports src by relative path, like tests/support/research.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { QxInputKind, QxOutput } from "../../src/lib/contracts/qx";
import { fetchOk, fetchError, searchOk, type Captured, type Hit } from "./research";
import { qxBody, routed } from "./qx";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "signals");
export const signalPage = (name: string): string => readFileSync(path.join(DIR, name), "utf8");

export const TARGET = { company: "Acme Invoices", domain: "acme.example" };

export const URLS = {
  news: "https://news.example.com/2026/12/acme-invoices-series-a",
  hiring: "https://boards.greenhouse.io/acmeinvoices/jobs/4012345",
  funding: "https://www.sec.gov/Archives/edgar/data/1999999/000199999926000001/primary_doc.xml",
  fundingCgi: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&company=acme+invoices",
  launch: "https://acme.example/changelog",
  launchShell: "https://acme.example/whats-new",
  docs: "https://docs.acme.example/integrations/xero",
  github: "https://github.com/acme-invoices/acme-sdk/releases",
  githubTree: "https://github.com/acme-invoices/acme-sdk/tree/main",
  linkedin: "https://www.linkedin.com/company/acme-invoices",
  lnkd: "https://lnkd.in/acmejobs",
} as const;

/** What a web search finds: every hit, LinkedIn ones included (the client drops those). */
export const HITS: Hit[] = [
  { url: URLS.linkedin, title: "Acme Invoices | LinkedIn" },
  { url: URLS.news, title: "Acme Invoices raises Series A", page_age: "2026-12-02" },
  { url: URLS.hiring, title: "Senior Data Engineer - Acme Invoices", page_age: "2026-11-28" },
  { url: URLS.lnkd, title: "Acme jobs" },
  { url: URLS.fundingCgi, title: "EDGAR company search" },
  { url: URLS.funding, title: "FORM D - Acme Invoices Inc." },
  { url: URLS.launch, title: "Acme changelog" },
  { url: URLS.launchShell, title: "What's new at Acme" },
  { url: URLS.docs, title: "Xero integration - Acme docs", page_age: "2026-11-25" },
  { url: URLS.githubTree, title: "acme-sdk at main" },
  { url: URLS.github, title: "Releases - acme-invoices/acme-sdk" },
];

interface PageSpec {
  url: string;
  file: string;
  kind: QxInputKind;
  reply: Omit<QxOutput, "url" | "source_type" | "followable_urls" | "injection_suspected" | "company_domain">;
}

/** Each readable page and the extraction QX returns for it. */
export const PAGES: PageSpec[] = [
  {
    url: URLS.news,
    file: "news.txt",
    kind: "press",
    reply: {
      published_at: "2026-12-02",
      facts: [
        { field: "event_type", value: "funding", quote: "Acme Invoices has raised a 12 million euro Series A led by Northwind Ventures" },
        { field: "amount_text", value: "12 million euro", quote: "Acme Invoices has raised a 12 million euro Series A led by Northwind Ventures" },
      ],
    },
  },
  {
    url: URLS.hiring,
    file: "job-post.txt",
    kind: "job_board",
    reply: {
      published_at: "2026-11-28",
      facts: [
        { field: "job_title", value: "Senior Data Engineer", quote: "We are hiring a senior data engineer to own our invoice reconciliation pipeline" },
        { field: "tools_named", value: "Postgres, dbt", quote: "own our invoice reconciliation pipeline on Postgres and dbt" },
      ],
    },
  },
  {
    url: URLS.funding,
    file: "form-d.txt",
    kind: "filing",
    reply: {
      published_at: "2026-10-20",
      facts: [
        { field: "amount_sold_text", value: "$12,000,000", quote: "Total Offering Amount: $15,000,000 and the total amount sold to date is $12,000,000" },
        { field: "filing_date", value: "2026-10-20", quote: "Filed 2026-10-20 with the Securities and Exchange Commission under Rule 506(b)" },
      ],
    },
  },
  {
    url: URLS.launch,
    file: "changelog.txt",
    kind: "web_page",
    // No published_at: the date comes from the change_date fact.
    reply: {
      published_at: null,
      facts: [
        { field: "product_name", value: "Acme Payouts", quote: "Launched Acme Payouts, which pays every supplier invoice automatically on its due date" },
        { field: "change_date", value: "2026-11-30", quote: "2026-11-30 - Launched Acme Payouts, which pays every supplier invoice automatically" },
      ],
    },
  },
  {
    url: URLS.docs,
    file: "docs.txt",
    kind: "web_page",
    // No date at all on the extraction: the date comes from the search result's page_age.
    reply: {
      published_at: null,
      facts: [{ field: "integration_named", value: "Xero", quote: "The Xero integration syncs every paid invoice to your Xero ledger within one minute" }],
    },
  },
  {
    url: URLS.github,
    file: "github-releases.txt",
    kind: "github",
    reply: {
      published_at: null,
      facts: [
        { field: "topic", value: "webhooks", quote: "The TypeScript SDK now supports webhooks for paid, overdue and refunded invoice events" },
        { field: "release_date", value: "2026-11-18", quote: "Releases - acme-invoices/acme-sdk v3.2.0 - released 2026-11-18" },
      ],
    },
  },
];

/** The date each signal must be stored with, and where it came from. */
export const EXPECTED: Record<string, { url: string; publishedAt: string; kind: QxInputKind }> = {
  news: { url: URLS.news, publishedAt: "2026-12-02", kind: "press" },
  hiring: { url: URLS.hiring, publishedAt: "2026-11-28", kind: "job_board" },
  funding: { url: URLS.funding, publishedAt: "2026-10-20", kind: "filing" },
  launch: { url: URLS.launch, publishedAt: "2026-11-30", kind: "web_page" },
  docs: { url: URLS.docs, publishedAt: "2026-11-25", kind: "web_page" },
  github: { url: URLS.github, publishedAt: "2026-11-18", kind: "github" },
};

const tools = (c: Captured) => (c.body.tools as Array<{ type?: string }> | undefined) ?? [];

/** The whole web in one transport. `extra` pages (url → text) override or add fetchable pages. */
export function signalWeb(extra: Array<{ url: string; text: string; reply?: QxOutput }> = [], hits: Hit[] = HITS) {
  return routed((c) => {
    const t = tools(c);
    const msg = JSON.stringify(c.body.messages);
    if (String(t[0]?.type).startsWith("web_search")) return searchOk(hits);
    if (String(t[0]?.type).startsWith("web_fetch")) {
      const all = [...extra.map((e) => ({ url: e.url, text: e.text })), ...PAGES.map((p) => ({ url: p.url, text: signalPage(p.file) }))];
      if (msg.includes(URLS.launchShell)) return fetchOk({ url: URLS.launchShell, text: signalPage("app-shell.txt") });
      const p = all.sort((a, b) => b.url.length - a.url.length).find((x) => msg.includes(x.url));
      return p ? fetchOk({ url: p.url, text: p.text }) : fetchError(msg.match(/https?:\/\/[^\s"\\]+/)?.[0] ?? "", "url_not_accessible");
    }
    // A tool-less call is QX: answer for whichever page's text it carries.
    for (const e of extra) if (e.reply && msg.includes(JSON.stringify(e.text.split("\n")[0]).slice(1, -1))) return qxBody(e.reply);
    for (const p of PAGES) {
      const firstLine = signalPage(p.file).split("\n")[0];
      if (msg.includes(firstLine)) {
        return qxBody({ ...p.reply, url: p.url, source_type: p.kind, company_domain: "acme.example", injection_suspected: false, followable_urls: [] });
      }
    }
    return qxBody({ url: null, published_at: null, company_domain: null, source_type: "web_page", facts: [], injection_suspected: false, followable_urls: [] });
  });
}
