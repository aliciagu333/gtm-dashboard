/**
 * Setup step 2's reading of the founder's company (D267): the whole website, then public pages
 * about the company and its founders (their own sites, articles, interviews). The plan is fixed
 * in code; no model chooses what to do next:
 *   1. the page the founder gave;
 *   2. the rest of that site: links on the page, the sitemap and one search of the site;
 *   3. searches for the company, then for each founder found so far.
 * Every page is fetched by the research client and read only by the quarantined extractor (QX);
 * the profiler's model call sees QX fields alone (GC-G2). LinkedIn is never read (GC-G1). A page
 * on another site counts only when code finds this company on it, so a namesake is not mixed in,
 * and such a page gives no facts when it tries to instruct an assistant (D320). Searches carry
 * only a company's or person's name that has the shape of one (`safeName`), never page text. Each call is reserved on
 * the founder's daily cap by the injected deps; running out part way keeps what was found.
 */
import type { QxFact } from "../contracts/qx";
import type { SearchHit } from "../contracts/research";
import { detectInjection } from "../compliance/qx-detect";
import { hostnameOf, isBlockedUrl } from "../research/denylist";
import type { CompanyResearch, Founder, ProfileFields, ResearchPage, ResearchPageKind } from "./profile";
import { accountFailure, draftProfile, OUTCOME_FAILURE, type ProfilerDeps, type SiteFailure } from "./profiler";

export interface ResearchLimits {
  /** Pages of the founder's own site, the first one included. */
  ownPages: number;
  /** Pages on other sites. */
  webPages: number;
  /** Founders searched for by name. */
  founders: number;
  /** No new page is started after this long. */
  maxMs: number;
}

export const FULL_RESEARCH: ResearchLimits = { ownPages: 25, webPages: 15, founders: 3, maxMs: 150_000 };
/** Only the page the founder gave. */
export const HOME_ONLY: ResearchLimits = { ownPages: 1, webPages: 0, founders: 0, maxMs: 150_000 };

const PARALLEL = 5;
const PAGES_PER_HOST = 2;
const DRAFT_FACTS = 60;
const SAVED_FACTS = 80;
const MAX_FOUNDERS = 8;

export interface CompanyResearchDeps extends ProfilerDeps {
  nowMs?: () => number;
  limits?: ResearchLimits;
}

export interface ResearchProgress {
  pagesRead: number;
  founders: string[];
}

export type CompanyResearchResult = { ok: true; fields: ProfileFields; research: CompanyResearch } | { ok: false; code: SiteFailure };

const squash = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const bareHost = (url: string): string => (hostnameOf(url) ?? "").replace(/^www\./, "");

const onHost = (url: string, host: string): boolean => {
  const h = bareHost(url);
  return h === host || h.endsWith(`.${host}`);
};

/** Hosts where many people keep pages under one address, so only the founder's own path is theirs. */
const SHARED_HOSTS = ["github.com", "gitlab.com", "sites.google.com", "docs.google.com", "medium.com", "linktr.ee", "about.me", "notion.so", "bio.link", "beacons.ai", "producthunt.com", "ycombinator.com", "crunchbase.com", "facebook.com", "instagram.com", "x.com", "twitter.com", "youtube.com", "tiktok.com", "huggingface.co", "wellfound.com", "npmjs.com", "pypi.org", "apps.apple.com", "play.google.com", "etsy.com", "gumroad.com", "patreon.com", "behance.net", "dribbble.com"];
/** Hosts that give each customer a subdomain: "docs.vercel.app" is not a part of "vercel.app". */
const SUBDOMAIN_HOSTS = ["github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "web.app", "herokuapp.com", "notion.site", "webflow.io", "framer.website", "framer.app", "wixsite.com", "wordpress.com", "substack.com", "carrd.co", "gitbook.io", "readthedocs.io", "myshopify.com", "squarespace.com", "medium.com", "blogspot.com"];
const PART_OF_SITE = /^(docs?|app|blog|help|support|web|home|info|about|learn|developers?|get|go|try|en|m)\./;
const COUNTRY_SUFFIX = /^(co|com|org|net|ac|gov|or|ne)\.[a-z]{2}$/;
/** Parts of a site that its visitors write. */
const VISITORS_WRITE = /^(community|forum|forums|discuss|discourse)\./;

export interface Site {
  host: string;
  /** The founder's part of a shared host ("/acme"); empty on their own domain. */
  path: string;
}

/** The founder's site for the address they gave: docs.acme.com belongs to acme.com. */
export function siteOf(url: string): Site {
  const host = bareHost(url);
  if (SHARED_HOSTS.includes(host)) return { host, path: new URL(url).pathname.replace(/\/+$/, "").toLowerCase() };
  const parent = host.replace(PART_OF_SITE, "");
  const usable = parent.includes(".") && !COUNTRY_SUFFIX.test(parent) && !SUBDOMAIN_HOSTS.includes(parent);
  return { host: usable ? parent : host, path: "" };
}

/** True when `url` is on the founder's site: its host or a subdomain, inside its path on a shared host. */
export function onSite(url: string, site: Site): boolean {
  const h = bareHost(url);
  if (!onHost(url, site.host) || (h !== site.host && VISITORS_WRITE.test(h))) return false;
  if (!site.path) return true;
  const p = new URL(url).pathname.toLowerCase();
  return p === site.path || p.startsWith(`${site.path}/`);
}

/** One spelling per page, so http/https, www, a trailing slash or a tracking query never read it twice. */
const pageKey = (url: string): string => `${bareHost(url)}${new URL(url).pathname.replace(/\/+$/, "").toLowerCase()}`;

const NOT_A_PAGE = /\.(pdf|png|jpe?g|gif|svg|webp|ico|css|js|json|xml|txt|zip|mp4|mov|mp3|woff2?|dmg|exe)$/i;
const NO_CONTENT = /\/(login|log-in|signin|sign-in|signup|sign-up|cart|checkout|account|wp-admin|cdn-cgi|_next)(\/|$)/i;

/** Links in page or sitemap text: full addresses, and markdown links relative to `base`. */
export function linksIn(text: string, base: string): string[] {
  const out: string[] = [];
  const add = (raw: string) => {
    try {
      const u = new URL(raw, base);
      if (u.protocol !== "http:" && u.protocol !== "https:") return;
      u.hash = "";
      u.search = "";
      out.push(u.href);
    } catch {
      // not a link
    }
  };
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'()[\]]+/gi)) add(m[0].replace(/[.,;:!?]+$/, ""));
  for (const m of text.matchAll(/\]\((\.?\/[^)\s]*)\)/g)) add(m[1]);
  return [...new Set(out)];
}

/** Reading order for the site's pages: who they are, what they sell, who buys it, news, the rest. */
function pageRank(url: string): number {
  const p = new URL(url).pathname.toLowerCase();
  if (p === "/" || /(about|team|founder|company|story|leader|people|mission)/.test(p)) return 0;
  if (/(product|platform|solution|feature|service|how)/.test(p)) return 1;
  if (/(customer|case|pricing|industr|use-)/.test(p)) return 2;
  if (/(news|press|media|interview|podcast|blog)/.test(p)) return 3;
  if (/(privacy|terms|cookie|legal)/.test(p)) return 9;
  return 5;
}

const LIKELY_PATHS = ["/about", "/team", "/company", "/product", "/pricing", "/blog", "/news"];

const PERSON = /^\p{Lu}[\p{L}'’.-]*(\s+(\p{Lu}[\p{L}'’.-]*|a[ls]-\p{Lu}[\p{L}'’-]*|los|las|ten|ter|de|del|della|der|den|di|da|das|do|dos|du|la|le|van|von|zu|bin|bint|ibn|al|el|y|e)){1,4}$/u;
const COMPANY = /^[\p{L}\p{N}][\p{L}\p{N}&.'’+ -]{0,39}$/u;

/** A name that may go into a search: the shape of a name, and nothing that reads as an instruction. */
export function safeName(name: string, shape: RegExp): boolean {
  return shape.test(name) && name.split(/\s+/).length <= 5 && !detectInjection({ text: name, controlsRemoved: 0, hiddenHeldText: false }).suspected;
}
const HONORIFIC = /^(dr|mr|mrs|ms|mx|prof|sir)\.?\s+/i;

/** A QX `founder` value ("Full name, role") as a founder, or null when it is not a person's name. */
export function parseFounder(value: string): { name: string; role: string } | null {
  const [first, ...rest] = value.split(/,|\s[–—-]\s/);
  const name = first.trim().replace(HONORIFIC, "");
  if (name.length > 60 || !safeName(name, PERSON)) return null;
  return { name, role: rest.join(",").trim().slice(0, 80) || "Founder" };
}

/** Adds the founders and their background facts from one page's facts. */
export function addFounders(founders: Founder[], facts: readonly QxFact[]): void {
  for (const f of facts) {
    if (f.field !== "founder") continue;
    const p = parseFounder(f.value);
    if (!p) continue;
    const known = founders.find((x) => squash(x.name) === squash(p.name));
    if (!known && founders.length < MAX_FOUNDERS) founders.push({ ...p, background: [] });
    else if (known && known.role === "Founder") known.role = p.role;
  }
  for (const f of facts) {
    if (f.field !== "founder_background") continue;
    const at = f.value.indexOf(":");
    if (at < 0) continue;
    const who = squash(f.value.slice(0, at).trim().replace(HONORIFIC, ""));
    const fact = f.value.slice(at + 1).trim();
    const known = founders.find((x) => squash(x.name) === who);
    if (known && fact && known.background.length < 4 && !known.background.some((b) => squash(b) === squash(fact))) known.background.push(fact);
  }
}

/** Whose fact a founder fact is ("Name, role" or "Name: background"), squashed for comparing. */
const factOwner = (value: string): string => squash(value.split(/[,:]|\s[–—-]\s/)[0].trim().replace(HONORIFIC, ""));

const ownsHost = (name: string, url: string): boolean => {
  const last = squash(name.split(/\s+/).at(-1) ?? "");
  return last.length >= 4 && squash(bareHost(url).split(".")[0]).includes(last);
};

/** The research with these founders taken out: their facts and their own sites go too. */
export function withoutFounders(research: CompanyResearch, names: readonly string[]): CompanyResearch {
  if (names.length === 0) return research;
  const gone = new Set(names.map(squash));
  const founders = research.founders.filter((f) => !gone.has(squash(f.name)));
  const theirs = (url: string) => names.some((n) => ownsHost(n, url)) && !founders.some((f) => ownsHost(f.name, url));
  const dropped = new Set(research.pages.filter((p) => p.kind === "founder_site" && theirs(p.url)).map((p) => p.url));
  return {
    ...research,
    founders,
    pages: research.pages.filter((p) => !dropped.has(p.url)),
    facts: research.facts.filter((f) => !dropped.has(f.url) && !(f.field.startsWith("founder") && gone.has(factOwner(f.value)))),
  };
}

export interface CompanyIdentity {
  /** The site's address: its host, with the founder's path on a shared host. */
  address: string;
  name: string | null;
  founders: readonly string[];
}

/**
 * True when the text is about this company: it carries the site's address, or a distinctive
 * (two words or more) company name, or a one-word name together with a founder's full name.
 */
export function mentionsCompany(text: string, id: CompanyIdentity): boolean {
  const lower = text.normalize("NFKC").toLowerCase();
  if (new RegExp(`(^|[^a-z0-9-])${escapeRe(id.address)}($|[^a-z0-9-])`).test(lower)) return true;
  const squashed = squash(text);
  const label = squash(id.address.includes("/") ? (id.address.split("/").at(-1) ?? "") : id.address.split(".")[0]);
  if (label.length >= 12 && squashed.includes(label)) return true;
  const name = id.name?.trim() ?? "";
  if (!name) return false;
  if (/\s/.test(name) && squash(name).length >= 8) return squashed.includes(squash(name));
  const asWord = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(name.toLowerCase())}($|[^\\p{L}\\p{N}])`, "u");
  return asWord.test(lower) && id.founders.some((f) => squashed.includes(squash(f)));
}

const LEGAL_SUFFIX = /,?\s+(inc|llc|ltd|gmbh|corp|co)\.?$/i;

/**
 * The company's name from its own pages only (`names`: each page's names): the first page's, else
 * the one most pages give. A customer named in a case study does not become the company.
 */
export function companyName(names: ReadonlyMap<string, readonly string[]>, firstPage: string): string | null {
  const clean = (v: readonly string[]) => v.map((n) => n.replace(LEGAL_SUFFIX, "").trim()).filter((n) => safeName(n, COMPANY));
  const first = clean(names.get(firstPage) ?? [])[0];
  if (first) return first;
  const count = new Map<string, number>();
  for (const v of names.values()) for (const n of new Set(clean(v))) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Sites whose pages are video or behind a sign-in: worth a link, never a fetch. */
const LINK_ONLY = ["youtube.com", "youtu.be", "vimeo.com", "x.com", "twitter.com", "instagram.com", "facebook.com", "tiktok.com", "spotify.com"];
const linkOnly = (url: string): boolean => LINK_ONLY.some((d) => onHost(url, d));
/** People-data sites largely repeat LinkedIn profiles, so they are neither read nor listed (GC-G1). */
const PEOPLE_DATA = ["rocketreach.co", "zoominfo.com", "apollo.io", "contactout.com", "signalhire.com", "lusha.com", "theorg.com", "leadiq.com", "clay.com", "kaspr.io", "wiza.co"];
const peopleData = (url: string): boolean => PEOPLE_DATA.some((d) => onHost(url, d));

function pageKind(url: string, title: string, founders: readonly Founder[]): ResearchPageKind {
  if (founders.some((f) => ownsHost(f.name, url))) return "founder_site";
  return /(interview|podcast|episode|q&a|fireside|in conversation)/i.test(`${title} ${url}`) ? "interview" : "article";
}

/** Reads the founder's site (`url` already checked by checkSiteUrl) and the public web about it. */
export async function researchCompany(url: string, deps: CompanyResearchDeps, onProgress?: (p: ResearchProgress) => void): Promise<CompanyResearchResult> {
  const limits = deps.limits ?? FULL_RESEARCH;
  const now = deps.nowMs ?? (() => 0);
  const startedAt = now();
  const site = siteOf(url);
  const address = site.host + site.path;
  /** Each own page's company names. */
  const names = new Map<string, string[]>();
  const pages: ResearchPage[] = [];
  const facts: CompanyResearch["facts"] = [];
  const founders: Founder[] = [];
  const seen = new Set<string>();
  const ownLinks: string[] = [];
  const outsideLinks: string[] = [];
  /** Set when no further call can succeed (the cap, the key, the credit): keep what was found. */
  let stopped: SiteFailure | null = null;
  const mayContinue = () => stopped === null && now() - startedAt < limits.maxMs;
  const identity = (): CompanyIdentity => ({ address, name: companyName(names, url), founders: founders.map((f) => f.name) });

  /** A busy moment may pass; a refused key or an empty account will not, so nothing more is tried. */
  function stopFor<T extends SiteFailure | null>(account: T): T {
    if (account && account !== "claude_busy") stopped = account;
    return account;
  }

  /** The page's stored text, or why it could not be read. */
  async function fetchText(pageUrl: string): Promise<{ text: string; mediaType: string | null } | SiteFailure> {
    const fetched = await deps.research.fetch(pageUrl);
    if (fetched.status === "refused") {
      if (fetched.reason === "linkedin") return "linkedin";
      if (fetched.reason === "cost_cap" || fetched.reason === "spend_paused") return (stopped = "cost_cap");
      return "couldnt_read";
    }
    const account = accountFailure(fetched.callError);
    if (account) return stopFor(account);
    if (fetched.outcome !== "ok" && fetched.outcome !== "partial") return OUTCOME_FAILURE[fetched.outcome] ?? "couldnt_read";
    const source = await deps.sources.get(fetched.sourceId);
    if (!source?.snapshotText?.trim()) return "couldnt_read";
    return { text: source.snapshotText, mediaType: source.mediaType };
  }

  /** Reads one page into the results; returns why not when it could not. */
  async function readPage(pageUrl: string, title: string, own: boolean): Promise<SiteFailure | null> {
    const got = await fetchText(pageUrl);
    if (typeof got === "string") return got;
    if (!own && !mentionsCompany(`${title}\n${got.text}`, identity())) return "couldnt_read";
    if (own) for (const l of linksIn(got.text, pageUrl)) if (onSite(l, site)) ownLinks.push(l);
    // The untrusted page goes to QX and nowhere else.
    const read = await deps.qx.extract({
      kind: "company_profile",
      text: got.text,
      mediaType: got.mediaType === "text/html" ? "text/html" : "text/plain",
      url: pageUrl,
    });
    if (!read.ok) {
      if (read.callError === "cost_cap" || read.callError === "spend_paused") return (stopped = "cost_cap");
      return stopFor(accountFailure(read.callError)) ?? "couldnt_read";
    }
    const usable = own || !read.output.injection_suspected ? read.output.facts : [];
    addFounders(founders, usable);
    if (own) names.set(pageUrl, usable.filter((f) => f.field === "company_name").map((f) => f.value));
    for (const f of usable) {
      if (!f.value.trim() || facts.some((x) => x.field === f.field && squash(x.value) === squash(f.value))) continue;
      facts.push({ field: f.field, value: f.value.trim(), url: pageUrl });
    }
    if (own) {
      for (const l of read.output.followable_urls) {
        if (onSite(l, site)) ownLinks.push(l);
        else outsideLinks.push(l);
      }
    }
    pages.push({ url: pageUrl, title: title || pageUrl, kind: own ? "own_site" : pageKind(pageUrl, title, founders), read: true });
    onProgress?.({ pagesRead: pages.filter((p) => p.read).length, founders: founders.map((f) => f.name) });
    return null;
  }

  async function inParallel<T>(items: readonly T[], work: (item: T) => Promise<unknown>): Promise<void> {
    let next = 0;
    const worker = async () => {
      while (next < items.length && mayContinue()) await work(items[next++]);
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
  }

  async function search(query: string): Promise<readonly SearchHit[]> {
    if (!mayContinue()) return [];
    const r = await deps.research.search(query, { maxUses: 1 });
    if (r.status === "ok") return r.results;
    if (r.status === "refused") stopped = "cost_cap";
    else stopFor(accountFailure(r.errorCode));
    return [];
  }

  // 1. The page the founder gave.
  deps.research.allowUserUrl(url);
  seen.add(pageKey(url));
  const homeFailure = await readPage(url, "", true);
  if (homeFailure && (stopped || homeFailure === "linkedin" || homeFailure === "claude_busy")) return { ok: false, code: stopped ?? homeFailure };

  // 2. The rest of the site, unless it asks robots not to read it.
  if (limits.ownPages > 1 && homeFailure !== "blocked") {
    const origin = new URL(url).origin;
    // docs.acme.com was given: acme.com is the site's front page too.
    const front = site.path || bareHost(url) === site.host ? null : `https://${site.host}`;
    const sitemapLinks = async (address: string): Promise<string[]> => {
      deps.research.allowUserUrl(address);
      const got = await fetchText(address);
      return typeof got === "string" ? [] : linksIn(got.text, address).filter((l) => onSite(l, site));
    };
    const fromSitemap = async (): Promise<string[]> => {
      if (site.path) return [];
      const links = (await Promise.all([origin, ...(front ? [front] : [])].map((o) => sitemapLinks(`${o}/sitemap.xml`)))).flat();
      const nested = links.filter((l) => /\.xml$/i.test(new URL(l).pathname)).slice(0, 3);
      const more = await Promise.all(nested.map(sitemapLinks));
      return [...links, ...more.flat()];
    };
    const [mapped, hits] = await Promise.all([fromSitemap(), search(`site:${address}`)]);
    const found = [...(front ? [`${front}/`] : []), ...mapped, ...hits.map((h) => h.url)];
    let budget = limits.ownPages - 1;
    // Twice: pages read in the first pass can link to pages nothing else listed.
    for (let pass = 0; pass < 2 && budget > 0 && mayContinue(); pass++) {
      const links = pass === 0 ? [...ownLinks, ...found] : [...ownLinks];
      if (pass === 0 && !site.path && links.length < 3) links.push(...LIKELY_PATHS.map((p) => (front ?? origin) + p));
      const batch: string[] = [];
      for (const l of links.filter((x) => onSite(x, site)).sort((a, b) => pageRank(a) - pageRank(b) || a.length - b.length)) {
        const path = new URL(l).pathname;
        if (batch.length >= budget || NOT_A_PAGE.test(path) || NO_CONTENT.test(path) || seen.has(pageKey(l))) continue;
        seen.add(pageKey(l));
        batch.push(l);
      }
      budget -= batch.length;
      // These addresses are on the site the founder asked us to read, so theirs is the permission.
      for (const l of batch) deps.research.allowUserUrl(l);
      await inParallel(batch, (l) => readPage(l, "", true));
    }
  }

  // 3. The public web: the company first, then each founder found so far.
  if (limits.webPages > 0) {
    const perHost = new Map<string, number>();
    let budget = limits.webPages;
    const readHits = async (hits: readonly { url: string; title: string }[], most: number): Promise<void> => {
      const batch: { url: string; title: string }[] = [];
      for (const h of hits) {
        if (isBlockedUrl(h.url) || peopleData(h.url) || onSite(h.url, site) || seen.has(pageKey(h.url) + new URL(h.url).search)) continue;
        const title = h.title.replace(/\s+/g, " ").trim().slice(0, 140);
        if (linkOnly(h.url)) {
          seen.add(pageKey(h.url) + new URL(h.url).search);
          if (mentionsCompany(title, identity())) pages.push({ url: h.url, title, kind: pageKind(h.url, title, founders), read: false });
          continue;
        }
        const host = bareHost(h.url);
        if (batch.length >= Math.min(most, budget) || (perHost.get(host) ?? 0) >= PAGES_PER_HOST) continue;
        seen.add(pageKey(h.url) + new URL(h.url).search);
        perHost.set(host, (perHost.get(host) ?? 0) + 1);
        batch.push({ url: h.url, title });
      }
      budget -= batch.length;
      await inParallel(batch, (h) => readPage(h.url, h.title, false));
    };
    const interleave = (lists: readonly (readonly SearchHit[])[]): SearchHit[] =>
      Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => (l[i] ? [l[i]] : []))).flat();

    const name = identity().name ?? (site.path ? (site.path.split("/").at(-1) ?? site.host) : site.host.split(".")[0]);
    const about = await Promise.all([search(`"${name}" ${address} founders`), search(`"${name}" founder interview OR podcast`), search(`"${name}" ${address} news`)]);
    for (const l of outsideLinks) deps.research.allowFollowable?.(l);
    await readHits([...outsideLinks.map((l) => ({ url: l, title: "" })), ...interleave(about)], Math.ceil(limits.webPages * 0.6));
    const byFounder = await Promise.all(
      founders.slice(0, limits.founders).flatMap((f) => [search(`"${f.name}" ${name}`), search(`"${f.name}" ${name} personal website OR blog OR interview`)]),
    );
    await readHits(interleave(byFounder), limits.webPages);
  }

  // The draft: the site's own words first, then what others say. Founders' facts are not product facts.
  const own = new Set(pages.filter((p) => p.kind === "own_site").map((p) => p.url));
  const product = facts.filter((f) => f.field !== "company_name" && !f.field.startsWith("founder"));
  const ordered = [...product.filter((f) => own.has(f.url)), ...product.filter((f) => !own.has(f.url))].slice(0, DRAFT_FACTS);
  if (ordered.length === 0) return { ok: false, code: homeFailure && homeFailure !== "couldnt_read" ? homeFailure : (stopped ?? "couldnt_read") };
  const called = identity().name;
  if (called) ordered.unshift({ field: "company_name", value: called, url });
  const draft = await draftProfile(ordered.map((f) => ({ field: f.field, value: f.value, quote: "" })), deps.model);
  if (!draft.ok) return draft;
  return { ok: true, fields: draft.fields, research: { siteRead: homeFailure === null, founders, pages, facts: facts.slice(0, SAVED_FACTS) } };
}
