/**
 * DNS-over-HTTPS helper (BP-03e). The browser cannot ask DNS directly, so it asks Google's
 * public JSON resolver (https://dns.google/resolve?name=...&type=...) instead. Used by the
 * domain checks (BP-06, BP-11) to look up MX, SPF, DMARC and DKIM records.
 *
 * - Free, no key, no account: one GET per lookup, nothing is stored.
 * - The network call is passed in as a transport, so tests use fixtures and never go online.
 * - Every failure is RETURNED as a plain code (never thrown). "No such record" (NXDOMAIN or an
 *   empty answer) is not a failure: it comes back as ok with an empty list.
 * - TXT strings arrive quoted and can be split into several quoted chunks; they are joined back
 *   into one plain string before any parsing.
 */

export const DOH_BASE = "https://dns.google/resolve";

/** Fetches one URL and returns the HTTP status and the parsed JSON body; may throw when offline. */
export type DohTransport = (url: string) => Promise<{ status: number; body: unknown }>;

export type DohRecordType = "MX" | "TXT";

export type DohErrorCode = "network" | "server_error" | "bad_response";

export type DohResult = { ok: true; answers: string[] } | { ok: false; code: DohErrorCode };

/** DNS record type numbers as they appear in Answer[].type. */
const TYPE_NUMBER: Record<DohRecordType, number> = { MX: 15, TXT: 16 };

/** DNS response codes that mean "the answer is: nothing here", not "the lookup broke". */
const STATUS_NOERROR = 0;
const STATUS_NXDOMAIN = 3;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Builds the resolver URL for one name and record type. */
export function dohUrl(name: string, type: DohRecordType): string {
  const url = new URL(DOH_BASE);
  url.searchParams.set("name", name);
  url.searchParams.set("type", type);
  return url.toString();
}

/** Looks up one name and record type. Never throws. */
export async function dohLookup(transport: DohTransport, name: string, type: DohRecordType): Promise<DohResult> {
  let res: { status: number; body: unknown };
  try {
    res = await transport(dohUrl(name, type));
  } catch {
    return { ok: false, code: "network" };
  }
  if (!Number.isInteger(res.status) || res.status < 200 || res.status > 299) {
    return { ok: false, code: "server_error" };
  }
  const body = res.body;
  if (!isRecord(body) || typeof body.Status !== "number") return { ok: false, code: "bad_response" };
  if (body.Status === STATUS_NXDOMAIN) return { ok: true, answers: [] };
  if (body.Status !== STATUS_NOERROR) return { ok: false, code: "server_error" };
  if (body.Answer === undefined) return { ok: true, answers: [] };
  if (!Array.isArray(body.Answer)) return { ok: false, code: "bad_response" };
  const wanted = TYPE_NUMBER[type];
  const answers: string[] = [];
  for (const a of body.Answer as unknown[]) {
    // Answers can include other types (for example a CNAME on the way); keep only the one asked for.
    if (isRecord(a) && a.type === wanted && typeof a.data === "string") answers.push(a.data);
  }
  return { ok: true, answers };
}

/**
 * Turns one TXT answer into plain text: `"v=spf1 include:x " "~all"` becomes
 * `v=spf1 include:x ~all`. Text without quotes is returned as it is.
 */
export function unquoteTxt(data: string): string {
  const s = data.trim();
  if (!s.startsWith('"')) return s;
  let out = "";
  let inQuote = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (!inQuote) {
      if (ch === '"') inQuote = true;
      continue; // spaces between chunks are not part of the text
    }
    if (ch === "\\" && i + 1 < s.length) {
      const digits = s.slice(i + 1, i + 4);
      if (/^\d{3}$/.test(digits)) {
        out += String.fromCharCode(Number(digits));
        i += 3;
      } else {
        out += s[i + 1];
        i += 1;
      }
      continue;
    }
    if (ch === '"') {
      inQuote = false;
      continue;
    }
    out += ch;
  }
  return out;
}

/** Splits a "k=v; k2=v2" record into lower-case tags. */
function tags(record: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of record.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    if (key && !map.has(key)) map.set(key, part.slice(eq + 1).trim());
  }
  return map;
}

export interface SpfResult {
  found: boolean;
  /** The first SPF record found, as plain text; null when none. */
  record: string | null;
  /** More than one SPF record is a real-world mistake: receivers then treat SPF as broken. */
  multiple: boolean;
}

export function parseSpf(txts: string[]): SpfResult {
  const spf = txts.map(unquoteTxt).filter((t) => /^v=spf1(\s|$)/i.test(t));
  return { found: spf.length > 0, record: spf[0] ?? null, multiple: spf.length > 1 };
}

export type DmarcPolicy = "none" | "quarantine" | "reject";

export interface DmarcResult {
  found: boolean;
  policy: DmarcPolicy | null;
  record: string | null;
}

export function parseDmarc(txts: string[]): DmarcResult {
  const record = txts.map(unquoteTxt).find((t) => /^v\s*=\s*DMARC1\s*(;|$)/i.test(t));
  if (record === undefined) return { found: false, policy: null, record: null };
  const p = tags(record).get("p")?.toLowerCase();
  // A DMARC record with no (or an unknown) policy behaves like p=none.
  const policy: DmarcPolicy = p === "quarantine" || p === "reject" ? p : "none";
  return { found: true, policy, record };
}

export interface DkimResult {
  found: boolean;
  record: string | null;
}

export function parseDkim(txts: string[]): DkimResult {
  for (const text of txts.map(unquoteTxt)) {
    const t = tags(text);
    const isDkim = /^v\s*=\s*DKIM1\s*(;|$)/i.test(text) || t.has("p");
    if (!isDkim) continue;
    // An empty p= means the key was revoked: the selector no longer signs mail.
    const key = t.get("p");
    if (key === undefined || key === "") continue;
    return { found: true, record: text };
  }
  return { found: false, record: null };
}

export interface MxHost {
  priority: number;
  host: string;
}

/** Parses "10 alt1.aspmx.l.google.com." answers; lowest priority number first, then by host. */
export function parseMx(answers: string[]): MxHost[] {
  const out: MxHost[] = [];
  for (const a of answers) {
    const m = /^\s*(\d+)\s+(\S+)\s*$/.exec(a);
    if (!m) continue;
    out.push({ priority: Number(m[1]), host: m[2].replace(/\.$/, "").toLowerCase() });
  }
  return out.sort((x, y) => x.priority - y.priority || (x.host < y.host ? -1 : x.host > y.host ? 1 : 0));
}

export interface DomainCheck {
  mx: MxHost[];
  spf: SpfResult;
  dmarc: DmarcResult;
  dkim: (DkimResult & { selector: string })[];
}

export interface CheckDomainOptions {
  /** DKIM selectors to try, e.g. "google" for Google Workspace. */
  dkimSelectors: string[];
}

/**
 * Checks a sending domain's mail records. A lookup that fails counts as "not found" here;
 * callers that must tell "missing" from "could not check" use dohLookup directly.
 */
export async function checkDomain(transport: DohTransport, domain: string, options: CheckDomainOptions): Promise<DomainCheck> {
  const answersOf = async (name: string, type: DohRecordType): Promise<string[]> => {
    const r = await dohLookup(transport, name, type);
    return r.ok ? r.answers : [];
  };
  const [mx, txt, dmarc, ...dkim] = await Promise.all([
    answersOf(domain, "MX"),
    answersOf(domain, "TXT"),
    answersOf(`_dmarc.${domain}`, "TXT"),
    ...options.dkimSelectors.map((s) => answersOf(`${s}._domainkey.${domain}`, "TXT")),
  ]);
  return {
    mx: parseMx(mx),
    spf: parseSpf(txt),
    dmarc: parseDmarc(dmarc),
    dkim: options.dkimSelectors.map((selector, i) => ({ selector, ...parseDkim(dkim[i] ?? []) })),
  };
}
