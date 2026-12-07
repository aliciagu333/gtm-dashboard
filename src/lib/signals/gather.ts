/**
 * Public-signal gatherers (F-S2-11, D161; AGENTS §1 "QX field sets", §5 rate limits).
 *
 * Six gatherers (news, hiring, funding, launch, docs, GitHub) share one path: a web search
 * through the BP-03b research client, a per-signal URL rule on each hit, a web fetch (stored as
 * a source by the client), the quarantined extractor (QX) on the stored snapshot, and one save
 * that marks the source with its signal and date and adds the QX facts as evidence.
 *
 *  - Form D is read from sec.gov /Archives paths only; robots.txt disallows /cgi-bin and the
 *    other EDGAR paths, so those are "couldn't read" and never fetched.
 *  - GitHub pages are public github.com pages outside the paths its robots.txt disallows.
 *  - LinkedIn is never used (the client also drops and refuses it).
 *  - A refused, JavaScript-only or unreadable page, or one with no date, is "couldn't read" with
 *    its reason. QX's followable_urls are never followed here.
 */
import type { Quarantine, QxInputKind } from "../contracts/qx";
import type { ResearchClient, ResearchRefusal, SourceReader } from "../contracts/research";
import { hostnameOf, isBlockedUrl } from "../research/denylist";
import type { SignalStore } from "./store";

export type SignalKind = "news" | "hiring" | "funding" | "launch" | "docs" | "github";

export const SIGNALS: readonly SignalKind[] = ["news", "hiring", "funding", "launch", "docs", "github"];

/** The QX input kind (and sources.kind) each signal's pages are read as (AGENTS §1). */
export const SIGNAL_SOURCE_KIND: Readonly<Record<SignalKind, QxInputKind>> = {
  news: "press",
  hiring: "job_board",
  funding: "filing",
  launch: "web_page",
  docs: "web_page",
  github: "github",
};

export interface SignalTarget {
  company: string;
  domain: string;
}

export interface GatherDeps {
  research: ResearchClient;
  sources: SourceReader;
  qx: Quarantine;
  store: SignalStore;
  /** Signals stored per gatherer run (default 3). */
  maxPages?: number;
}

export interface StoredSignal {
  sourceId: string;
  url: string;
  /** YYYY-MM-DD. */
  publishedAt: string;
  signal: SignalKind;
  injectionSuspected: boolean;
  /** Evidence claims added (0 when injection is suspected). */
  facts: number;
}

export interface GatherResult {
  signal: SignalKind;
  stored: StoredSignal[];
  couldntRead: Array<{ url: string; reason: string }>;
}

export type SignalUrlVerdict = { use: true } | { use: false; reason: string | null };

const DEFAULT_MAX_PAGES = 3;
const SEARCH_MAX_USES = 2;

/** Refusals that hold for every later call in this run, so gathering stops. */
const STOP_REFUSALS: readonly ResearchRefusal[] = ["cost_cap", "discovery_paused", "spend_paused"];

/** QX fields that carry a date (AGENTS §1 field sets). */
const DATE_FIELDS: readonly string[] = [
  "event_date",
  "posted_date",
  "filing_date",
  "date_of_first_sale",
  "release_date",
  "change_date",
  "incorporation_date",
];

const JOB_BOARD_HOSTS: readonly string[] = [
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "jobs.lever.co",
  "jobs.ashbyhq.com",
  "apply.workable.com",
];
const JOB_BOARD_SUFFIXES: readonly string[] = ["recruitee.com", "personio.de", "workable.com"];

const SEC_HOSTS: readonly string[] = ["sec.gov", "www.sec.gov"];

/** github.com robots.txt: repo-level paths (after owner/repo) that crawlers may not read. */
const GITHUB_ROBOTS_REPO_SEGMENTS: readonly string[] = [
  "tree",
  "raw",
  "blob",
  "commits",
  "blame",
  "archive",
  "compare",
  "graphs",
  "network",
  "stargazers",
  "watchers",
  "contributors",
  "branches",
  "pulse",
];
const GITHUB_ROBOTS_TOP_SEGMENTS: readonly string[] = ["search", "gist"];

const LAUNCH_PATHS: readonly string[] = ["/changelog", "/releases", "/whats-new", "/updates", "/launch", "/blog", "/news", "/press"];
const DOCS_PATHS: readonly string[] = ["/docs", "/help", "/developers", "/api"];
const HIRING_PATHS: readonly string[] = ["/careers", "/jobs"];

const ROBOTS_SEC = "couldn't read: sec.gov robots.txt allows only /Archives pages";
const ROBOTS_GITHUB = "couldn't read: github.com robots.txt disallows this page";

/** "https://www.Acme.example/" or "www.acme.example" -> "acme.example". */
function companyDomainOf(domain: string): string {
  const bare = domain.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split("/")[0].replace(/\.+$/, "");
  return bare.startsWith("www.") ? bare.slice(4) : bare;
}

function isOnDomain(host: string, domain: string): boolean {
  return domain !== "" && (host === domain || host.endsWith(`.${domain}`));
}

function isJobBoardHost(host: string): boolean {
  return JOB_BOARD_HOSTS.includes(host) || JOB_BOARD_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

function startsWithAny(path: string, prefixes: readonly string[]): boolean {
  const p = path.toLowerCase();
  return prefixes.some((pre) => p.startsWith(pre));
}

function githubRobotsDisallowed(u: URL): boolean {
  const segs = u.pathname.split("/").filter((s) => s !== "");
  if (segs.length > 0 && GITHUB_ROBOTS_TOP_SEGMENTS.includes(segs[0].toLowerCase())) return true;
  if (segs.slice(2).some((s) => GITHUB_ROBOTS_REPO_SEGMENTS.includes(s.toLowerCase()))) return true;
  return u.searchParams.has("tab");
}

/**
 * Whether a search hit is a page this signal reads. `reason: null` means it is simply not this
 * signal's kind of page (skipped silently); a string means it is, but can't be read.
 */
export function signalUrlRule(signal: SignalKind, url: string, target: SignalTarget): SignalUrlVerdict {
  const skip: SignalUrlVerdict = { use: false, reason: null };
  if (isBlockedUrl(url)) return skip;
  const host = hostnameOf(url);
  if (host === null) return skip;
  const u = new URL(url);
  const domain = companyDomainOf(target.domain);
  const onCompany = isOnDomain(host, domain);
  const isSec = SEC_HOSTS.includes(host);
  const isGithub = host === "github.com";

  switch (signal) {
    case "funding":
      if (!isSec) return skip;
      return u.pathname.startsWith("/Archives/") ? { use: true } : { use: false, reason: ROBOTS_SEC };
    case "github":
      if (!isGithub) return skip;
      return githubRobotsDisallowed(u) ? { use: false, reason: ROBOTS_GITHUB } : { use: true };
    case "hiring":
      if (isJobBoardHost(host)) return { use: true };
      return onCompany && startsWithAny(u.pathname, HIRING_PATHS) ? { use: true } : skip;
    case "launch":
      if (!onCompany || host === `docs.${domain}`) return skip;
      return startsWithAny(u.pathname, LAUNCH_PATHS) ? { use: true } : skip;
    case "docs":
      if (host === `docs.${domain}`) return { use: true };
      return onCompany && startsWithAny(u.pathname, DOCS_PATHS) ? { use: true } : skip;
    case "news":
      return onCompany || isJobBoardHost(host) || isSec || host.endsWith(".sec.gov") || isGithub ? skip : { use: true };
  }
}

/** The web searches each gatherer runs. */
function queriesFor(signal: SignalKind, target: SignalTarget): string[] {
  const name = `"${target.company}"`;
  const domain = companyDomainOf(target.domain);
  switch (signal) {
    case "news":
      return [`${name} news -site:${domain}`];
    case "hiring":
      return [`${name} jobs careers`];
    case "funding":
      return [`${name} Form D site:sec.gov/Archives`];
    case "launch":
      return [`${name} changelog OR "what's new" OR launch site:${domain}`];
    case "docs":
      return [`${name} documentation site:${domain}`];
    case "github":
      return [`${name} site:github.com`];
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** The YYYY-MM-DD at the start of a value, when it is a plausible calendar date. */
function isoDateOf(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const m = ISO_DATE.exec(value.trim());
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export async function gatherSignal(signal: SignalKind, target: SignalTarget, deps: GatherDeps): Promise<GatherResult> {
  const result: GatherResult = { signal, stored: [], couldntRead: [] };
  const maxPages = Math.max(1, Math.floor(deps.maxPages ?? DEFAULT_MAX_PAGES));
  const maxFetches = maxPages * 2;
  const kind = SIGNAL_SOURCE_KIND[signal];

  // Search: keep each hit's page_age as a fallback date (a search hit alone is never a source).
  const pageAge = new Map<string, string | null>();
  const urls: string[] = [];
  for (const query of queriesFor(signal, target)) {
    const found = await deps.research.search(query, { maxUses: SEARCH_MAX_USES });
    if (found.status !== "ok") return result;
    for (const hit of found.results) {
      if (pageAge.has(hit.url)) continue;
      pageAge.set(hit.url, hit.pageAge);
      urls.push(hit.url);
    }
  }

  let fetches = 0;
  for (const url of urls) {
    if (result.stored.length >= maxPages || fetches >= maxFetches) break;
    const rule = signalUrlRule(signal, url, target);
    if (!rule.use) {
      if (rule.reason !== null) result.couldntRead.push({ url, reason: rule.reason });
      continue;
    }

    fetches++;
    const fetched = await deps.research.fetch(url);
    if (fetched.status === "refused") {
      result.couldntRead.push({ url, reason: `couldn't read: refused (${fetched.reason})` });
      if (STOP_REFUSALS.includes(fetched.reason)) break;
      continue;
    }
    if (fetched.outcome !== "ok") {
      result.couldntRead.push({ url, reason: `couldn't read: ${fetched.outcome}` });
      continue;
    }

    const source = await deps.sources.get(fetched.sourceId);
    if (source === null || source.snapshotText === null) {
      result.couldntRead.push({ url, reason: "couldn't read: unreadable" });
      continue;
    }

    const extracted = await deps.qx.extract({
      kind,
      text: source.snapshotText,
      mediaType: source.mediaType === "text/html" ? "text/html" : "text/plain",
      url: source.url,
    });
    if (!extracted.ok) {
      result.couldntRead.push({ url, reason: "couldn't read: extraction failed" });
      continue;
    }
    const out = extracted.output;

    const factDate = out.facts.find((f) => DATE_FIELDS.includes(f.field) && isoDateOf(f.value) !== null);
    const publishedAt = isoDateOf(out.published_at) ?? isoDateOf(factDate?.value) ?? isoDateOf(pageAge.get(url));
    if (publishedAt === null) {
      result.couldntRead.push({ url, reason: "couldn't read: no date on the page" });
      continue;
    }

    const saved = await deps.store.save({
      sourceId: fetched.sourceId,
      url: source.url,
      signal,
      kind,
      publishedAt,
      injectionSuspected: out.injection_suspected,
      facts: out.facts,
      subject: companyDomainOf(target.domain),
    });
    if (saved.error !== undefined) {
      result.couldntRead.push({ url, reason: `couldn't save: ${saved.error}` });
      continue;
    }
    result.stored.push({
      sourceId: fetched.sourceId,
      url: source.url,
      publishedAt,
      signal,
      injectionSuspected: out.injection_suspected,
      facts: out.injection_suspected ? 0 : saved.claims,
    });
  }
  return result;
}
