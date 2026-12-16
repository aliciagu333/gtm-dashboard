/**
 * Sending-health step (BP-11, F-S4-07, GC-E3, EM-51…EM-55, BR-10). Reads SPF, DKIM and DMARC
 * through the BP-03e DNS-over-HTTPS helper and confirms DKIM signing from the founder's own test
 * message (DKIM-Signature d= and s=, d= aligned with From, that selector's key published).
 *
 * - A lookup that fails is "Couldn't check right now, try again", never a pass.
 * - No DKIM-Signature visible is "Couldn't confirm signing", never a pass.
 * - gmail.com / googlemail.com senders have no domain records to check: every verdict is N/A.
 * - The Gmail path is blocked until the domain passes; the manual path is only warned.
 * No AI anywhere: plain rules over DNS answers and one message header.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { dohLookup, parseDmarc, parseSpf, unquoteTxt, type DohTransport } from "../mail/dns";
import { addressOf } from "../mail/mime";
import { emailDomain } from "../research/domain";
import { dkimKeyBits } from "./dkim-key";

export { dkimKeyBits };

export type CheckStatus = "pass" | "warn" | "fail" | "unknown" | "na";
export type Overall = "passes" | "needs_fix" | "couldnt_check" | "na";
export type CheckName = "spf" | "dkim" | "dmarc";

export interface CheckVerdict {
  status: CheckStatus;
  reason: string;
}

export interface DomainFix {
  check: CheckName;
  text: string;
}

export interface DomainVerdict {
  domain: string | null;
  overall: Overall;
  headline: string;
  fixes: DomainFix[];
  spf: CheckVerdict;
  dkim: CheckVerdict;
  dmarc: CheckVerdict;
  /** The selector read from the test message's DKIM-Signature (s=), or null. */
  selector: string | null;
  signingConfirmed: boolean;
}

/** The founder's test message as BP-03e's adapter returns it (lower-case header names). */
export interface TestMessageLike {
  headers: Record<string, string>;
}

export const HEADLINE_PASSES = "Your email passes";
export const HEADLINE_COULDNT_CHECK = "Couldn't check right now, try again";
export const HEADLINE_NA = "Gmail addresses need no domain checks";
const COULDNT_CHECK_REASON = "Couldn't check right now, try again.";
const COULDNT_CONFIRM_SIGNING = "Couldn't confirm signing. Send a test to yourself, then check again.";

/** Free Gmail addresses: Google signs and sends them; there are no records of yours to check. */
const FREE_GMAIL = new Set(["gmail.com", "googlemail.com"]);

/** Most DNS lookups an SPF check may need (RFC 7208 §4.6.4). */
export const SPF_MAX_LOOKUPS = 10;

export function isFreeGmailDomain(domain: string): boolean {
  return FREE_GMAIL.has(domain.toLowerCase());
}

/** The From domain of an address ("Alicia <a@Acme.example>" -> "acme.example"), or null. */
export function fromDomain(fromAddress: string): string | null {
  const addr = addressOf(fromAddress) || fromAddress.trim().toLowerCase();
  return emailDomain(addr);
}

// ---------------------------------------------------------------------------------------------
// SPF

export type SpfError = "too_many" | "multiple" | "lookup_failed" | "loop" | "missing";
export interface SpfCount {
  count: number;
  error: SpfError | null;
}

const LOOKUP_TERM = /^[+\-~?]?(include|a|mx|ptr|exists)(?=$|[:/])/i;

/**
 * Counts the DNS lookups an SPF check of `domain` needs: include, a, mx, ptr, exists and
 * redirect, recursively through include and redirect. Fails above 10, on two SPF records, on a
 * loop, or on a missing record; a lookup that fails is "lookup_failed", never a pass.
 */
export async function spfLookupCount(domain: string, doh: DohTransport): Promise<SpfCount> {
  let count = 0;
  const stack = new Set<string>();

  const walk = async (name: string): Promise<SpfError | null> => {
    const key = name.toLowerCase().replace(/\.$/, "");
    if (stack.has(key)) return "loop";
    const r = await dohLookup(doh, key, "TXT");
    if (!r.ok) return "lookup_failed";
    const spf = parseSpf(r.answers);
    if (spf.multiple) return "multiple";
    if (!spf.record) return "missing";
    stack.add(key);
    try {
      let redirect: string | null = null;
      for (const term of spf.record.split(/\s+/).slice(1)) {
        if (term === "") continue;
        const m = LOOKUP_TERM.exec(term);
        if (m) {
          count++;
          if (count > SPF_MAX_LOOKUPS) return "too_many";
          if (m[1].toLowerCase() === "include") {
            const target = term.slice(term.indexOf(":") + 1);
            if (!term.includes(":") || target === "") return "missing";
            const e = await walk(target);
            if (e) return e;
            if (count > SPF_MAX_LOOKUPS) return "too_many";
          }
          continue;
        }
        const red = /^redirect=(.+)$/i.exec(term);
        if (red) {
          count++;
          if (count > SPF_MAX_LOOKUPS) return "too_many";
          redirect = red[1];
        }
      }
      if (redirect !== null) return await walk(redirect);
      return null;
    } finally {
      stack.delete(key);
    }
  };

  const error = await walk(domain);
  return { count, error };
}

function spfVerdict(r: SpfCount): CheckVerdict {
  switch (r.error) {
    case null:
      return { status: "pass", reason: "Your SPF record is set up." };
    case "lookup_failed":
      return { status: "unknown", reason: COULDNT_CHECK_REASON };
    case "too_many":
      return { status: "fail", reason: `Your SPF record needs more than ${SPF_MAX_LOOKUPS} DNS lookups, so receivers ignore it.` };
    case "multiple":
      return { status: "fail", reason: "Your domain has more than one SPF record, so receivers treat SPF as broken." };
    case "loop":
      return { status: "fail", reason: "Your SPF record includes itself in a loop, so receivers treat SPF as broken." };
    case "missing":
      return { status: "fail", reason: "Your domain has no working SPF record." };
  }
}

const SPF_FIX: Record<SpfError, string> = {
  too_many: `SPF: cut your SPF record down to ${SPF_MAX_LOOKUPS} DNS lookups or fewer. Remove "include:" entries for services you no longer send from.`,
  multiple: "SPF: keep exactly one TXT record starting with v=spf1. Merge the others into it, then delete them.",
  loop: "SPF: remove the include that points back to your own SPF record.",
  missing: "SPF: add one TXT record starting with v=spf1 that lists your email provider (for Google: v=spf1 include:_spf.google.com ~all).",
  lookup_failed: "",
};

// ---------------------------------------------------------------------------------------------
// DKIM

/** Splits "k=v; k2=v2" into lower-case keys (values trimmed, inner spaces removed). */
function tagMap(value: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of value.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq).trim().toLowerCase();
    if (k && !m.has(k)) m.set(k, part.slice(eq + 1).replace(/\s+/g, ""));
  }
  return m;
}

const DOMAIN_RE = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const SELECTOR_RE = /^[a-z0-9_](?:[a-z0-9_.-]{0,62})$/;

/** d= and s= of a DKIM-Signature header value (lower-case), or null when it can't be read. */
export function parseDkimSignature(value: string): { d: string; s: string } | null {
  const t = tagMap(value);
  const d = t.get("d")?.toLowerCase().replace(/\.$/, "");
  const s = t.get("s")?.toLowerCase();
  if (!d || !s || !DOMAIN_RE.test(d) || !SELECTOR_RE.test(s)) return null;
  return { d, s };
}

/**
 * Relaxed alignment (DMARC): the two domains are the same or one is a subdomain of the other.
 * Without the public suffix list this is stricter than DMARC's organisational-domain rule for
 * sibling subdomains (a false "needs a fix", never a false pass).
 */
export function aligned(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

interface DkimOutcome {
  verdict: CheckVerdict;
  fix: string | null;
  selector: string | null;
  /** d= of a readable signature, or null when none was visible. */
  signingDomain: string | null;
  signingConfirmed: boolean;
  lookupFailed: boolean;
}

async function checkDkim(domain: string, doh: DohTransport, testMessage: TestMessageLike | null): Promise<DkimOutcome> {
  const notConfirmed = (selector: string | null, signingDomain: string | null): DkimOutcome => ({
    verdict: { status: "unknown", reason: COULDNT_CONFIRM_SIGNING },
    fix: `DKIM: turn on DKIM signing for ${domain} in your email provider's admin settings, then send a test to yourself and check again.`,
    selector,
    signingDomain,
    signingConfirmed: false,
    lookupFailed: false,
  });
  const header = testMessage?.headers?.["dkim-signature"];
  if (!header) return notConfirmed(null, null);
  const sig = parseDkimSignature(header);
  if (!sig) return notConfirmed(null, null);
  const base = { selector: sig.s, signingDomain: sig.d, signingConfirmed: false, lookupFailed: false };

  if (!aligned(sig.d, domain)) {
    return {
      ...base,
      verdict: { status: "fail", reason: `Your email is signed for ${sig.d}, which doesn't match ${domain}.` },
      fix: `DKIM: set up signing with your own domain, ${domain}, in your email provider's admin settings (it now signs for ${sig.d}).`,
    };
  }

  const r = await dohLookup(doh, `${sig.s}._domainkey.${sig.d}`, "TXT");
  if (!r.ok) return { ...base, lookupFailed: true, fix: null, verdict: { status: "unknown", reason: COULDNT_CHECK_REASON } };
  const record = r.answers.map(unquoteTxt).find((t) => /^v\s*=\s*DKIM1\s*(;|$)/i.test(t) || tagMap(t).has("p"));
  const keyFix = `DKIM: publish the signing key for selector "${sig.s}" at ${sig.s}._domainkey.${sig.d} (copy it from your email provider's admin settings).`;
  if (!record) {
    return { ...base, fix: keyFix, verdict: { status: "fail", reason: `No signing key is published for selector "${sig.s}".` } };
  }
  const tags = tagMap(record);
  const p = tags.get("p") ?? "";
  if (p === "") {
    return { ...base, fix: keyFix, verdict: { status: "fail", reason: `The signing key for selector "${sig.s}" was removed.` } };
  }
  const k = (tags.get("k") ?? "rsa").toLowerCase();
  if (k === "ed25519") {
    return { ...base, signingConfirmed: true, fix: null, verdict: { status: "pass", reason: `Your email is signed with your domain (selector "${sig.s}").` } };
  }
  const bits = dkimKeyBits(p);
  if (bits === 0) {
    return { ...base, fix: keyFix, verdict: { status: "fail", reason: `The signing key for selector "${sig.s}" can't be read.` } };
  }
  if (bits < 1024) {
    return {
      ...base,
      fix: `DKIM: your signing key is too short (${bits} bits). Make a new 2048-bit key in your email provider's admin settings and publish it.`,
      verdict: { status: "fail", reason: `Your signing key is too short (${bits} bits). It needs 1024 bits, 2048 is best.` },
    };
  }
  if (bits < 2048) {
    return {
      ...base,
      signingConfirmed: true,
      fix: null,
      verdict: { status: "warn", reason: `Your email is signed, but the key is ${bits} bits. A 2048-bit key is safer.` },
    };
  }
  return { ...base, signingConfirmed: true, fix: null, verdict: { status: "pass", reason: `Your email is signed with your domain (selector "${sig.s}").` } };
}

// ---------------------------------------------------------------------------------------------
// DMARC

interface DmarcOutcome {
  verdict: CheckVerdict;
  fix: string | null;
  lookupFailed: boolean;
}

async function checkDmarc(domain: string, doh: DohTransport, dkim: DkimOutcome, spfPassed: boolean, testMessage: TestMessageLike | null): Promise<DmarcOutcome> {
  const r = await dohLookup(doh, `_dmarc.${domain}`, "TXT");
  if (!r.ok) return { lookupFailed: true, fix: null, verdict: { status: "unknown", reason: COULDNT_CHECK_REASON } };
  const dmarc = parseDmarc(r.answers);
  if (!dmarc.found) {
    return {
      lookupFailed: false,
      // GC-E3: app sending needs DMARC to align, so a missing record is a fix and blocks the Gmail
      // path. The stored status stays "warn" (fixed by EM-55 and the BP-11 acceptance test).
      fix: `DMARC: add a TXT record at _dmarc.${domain} (to start: v=DMARC1; p=none).`,
      verdict: { status: "warn", reason: "No DMARC record found. Add one to send from the app (p=none is fine to start)." },
    };
  }
  // Alignment: the DKIM signing domain, or the bounce (Return-Path) domain when SPF passes.
  const returnPath = fromDomain(testMessage?.headers?.["return-path"] ?? "");
  const spfAligned = spfPassed && returnPath !== null && aligned(returnPath, domain);
  const dkimAligned = dkim.signingDomain !== null && aligned(dkim.signingDomain, domain);
  if (!dkimAligned && !spfAligned) {
    if (dkim.signingDomain === null) {
      // No signature seen yet: alignment can't be confirmed; the DKIM fix covers it.
      return { lookupFailed: false, fix: null, verdict: { status: "unknown", reason: "Couldn't confirm DMARC alignment until signing is confirmed." } };
    }
    return {
      lookupFailed: false,
      fix: `DMARC: your email must be signed by ${domain} so it matches your From address. Set up DKIM signing with your own domain.`,
      verdict: { status: "fail", reason: `Your email doesn't align: it is signed for ${dkim.signingDomain}, not ${domain}.` },
    };
  }
  if (dmarc.policy === "none") {
    return { lookupFailed: false, fix: null, verdict: { status: "pass", reason: "DMARC aligns. Your policy is p=none (monitor only), which is fine to start." } };
  }
  return { lookupFailed: false, fix: null, verdict: { status: "pass", reason: "DMARC is set up and your email aligns." } };
}

// ---------------------------------------------------------------------------------------------
// Verdict

function naVerdict(domain: string): DomainVerdict {
  const na: CheckVerdict = { status: "na", reason: "Not needed for Gmail addresses." };
  return { domain, overall: "na", headline: HEADLINE_NA, fixes: [], spf: na, dkim: { ...na }, dmarc: { ...na }, selector: null, signingConfirmed: false };
}

export function headlineFor(overall: Overall, fixCount: number): string {
  if (overall === "passes") return HEADLINE_PASSES;
  if (overall === "couldnt_check") return HEADLINE_COULDNT_CHECK;
  if (overall === "na") return HEADLINE_NA;
  return fixCount === 1 ? "Needs 1 fix" : `Needs ${fixCount} fixes`;
}

export async function evaluateDomain(input: { fromAddress: string; doh: DohTransport; testMessage: TestMessageLike | null }): Promise<DomainVerdict> {
  const domain = fromDomain(input.fromAddress);
  if (domain === null) {
    const bad: CheckVerdict = { status: "unknown", reason: "That From address isn't a valid email address." };
    return {
      domain: null,
      overall: "needs_fix",
      headline: headlineFor("needs_fix", 1),
      fixes: [{ check: "spf", text: "Use a valid From address, then check again." }],
      spf: bad,
      dkim: { ...bad },
      dmarc: { ...bad },
      selector: null,
      signingConfirmed: false,
    };
  }
  if (isFreeGmailDomain(domain)) return naVerdict(domain);

  const spfCount = await spfLookupCount(domain, input.doh);
  const spf = spfVerdict(spfCount);
  const dkim = await checkDkim(domain, input.doh, input.testMessage);
  const dmarc = await checkDmarc(domain, input.doh, dkim, spf.status === "pass", input.testMessage);

  const fixes: DomainFix[] = [];
  if (spfCount.error && spfCount.error !== "lookup_failed") fixes.push({ check: "spf", text: SPF_FIX[spfCount.error] });
  if (dkim.fix) fixes.push({ check: "dkim", text: dkim.fix });
  if (dmarc.fix) fixes.push({ check: "dmarc", text: dmarc.fix });

  const lookupFailed = spfCount.error === "lookup_failed" || dkim.lookupFailed || dmarc.lookupFailed;
  const statuses = [spf.status, dkim.verdict.status, dmarc.verdict.status];
  const blocked = statuses.some((s) => s === "fail" || s === "unknown");
  const overall: Overall = lookupFailed ? "couldnt_check" : blocked || fixes.length > 0 ? "needs_fix" : "passes";
  // A needs_fix verdict always names at least one fix.
  if (overall === "needs_fix" && fixes.length === 0) fixes.push({ check: "dkim", text: COULDNT_CONFIRM_SIGNING });

  return {
    domain,
    overall,
    headline: headlineFor(overall, fixes.length),
    fixes,
    spf,
    dkim: dkim.verdict,
    dmarc: dmarc.verdict,
    selector: dkim.selector,
    signingConfirmed: dkim.signingConfirmed && overall !== "couldnt_check",
  };
}

// ---------------------------------------------------------------------------------------------
// Check again (stored) and the send gate

export async function recheckDomain(
  db: Db,
  ctx: ActionContext,
  input: { fromAddress: string; doh: DohTransport; testMessage: TestMessageLike | null; nowMs: number; idempotencyId: string },
): Promise<ActionResult<DomainVerdict>> {
  // DNS lookups happen before the transaction: no network call holds the database.
  const verdict = await evaluateDomain({ fromAddress: input.fromAddress, doh: input.doh, testMessage: input.testMessage });
  const domain = verdict.domain;
  return runAction<DomainVerdict>(db, ctx, {
    name: "health.domain_check",
    idempotencyId: input.idempotencyId,
    input: { domain },
    validate: () => (domain === null ? "That From address isn't a valid email address." : true),
    subject: domain ?? undefined,
    run: async (tx) => {
      await tx.query(
        `insert into sending_domains (domain, spf, dkim, dmarc, spf_reason, dkim_reason, dmarc_reason, dkim_selector, signing_confirmed_at, checked_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8,
                 case when $9::boolean then to_timestamp($10::float8 / 1000) end, to_timestamp($10::float8 / 1000))
         on conflict ((lower(domain))) do update set
           spf = excluded.spf, dkim = excluded.dkim, dmarc = excluded.dmarc,
           spf_reason = excluded.spf_reason, dkim_reason = excluded.dkim_reason, dmarc_reason = excluded.dmarc_reason,
           dkim_selector = excluded.dkim_selector, signing_confirmed_at = excluded.signing_confirmed_at, checked_at = excluded.checked_at`,
        [
          domain,
          verdict.spf.status,
          verdict.dkim.status,
          verdict.dmarc.status,
          verdict.spf.reason,
          verdict.dkim.reason,
          verdict.dmarc.reason,
          verdict.selector,
          verdict.signingConfirmed,
          input.nowMs,
        ],
      );
      return verdict;
    },
  });
}

export interface DomainGate {
  ok: boolean;
  warnOnly: boolean;
  reason: string;
}

const OK_STATUSES = new Set<CheckStatus>(["pass", "warn"]);

/**
 * GC-E3: the Gmail path sends only when the stored check passes (SPF and DKIM pass, DMARC record
 * present and aligned, signing confirmed). The manual path is never blocked here, only warned.
 */
export async function domainSendGate(db: Db, input: { ws: string; fromAddress: string; mode: "gmail" | "manual" }): Promise<DomainGate> {
  const domain = fromDomain(input.fromAddress);
  let problem: string | null = null;
  if (domain === null) {
    problem = "Your From address isn't a valid email address.";
  } else if (!isFreeGmailDomain(domain)) {
    const r = await db.query<{
      spf: CheckStatus;
      dkim: CheckStatus;
      dmarc: CheckStatus;
      spf_reason: string | null;
      dkim_reason: string | null;
      dmarc_reason: string | null;
      signed: string | null;
    }>(
      `select spf, dkim, dmarc, spf_reason, dkim_reason, dmarc_reason, signing_confirmed_at::text as signed
         from sending_domains where lower(domain) = $1`,
      [domain],
    );
    const row = r.rows[0];
    if (!row) {
      problem = `Check your domain (${domain}) first.`;
    } else {
      const reasons: string[] = [];
      if (row.spf !== "pass") reasons.push(row.spf_reason ?? "SPF isn't passing yet.");
      if (!OK_STATUSES.has(row.dkim)) reasons.push(row.dkim_reason ?? "DKIM isn't passing yet.");
      // DMARC must pass: its only "warn" is a missing record, which blocks the Gmail path (GC-E3).
      if (row.dmarc !== "pass") reasons.push(row.dmarc_reason ?? "DMARC isn't passing yet.");
      if (reasons.length === 0 && row.signed === null) reasons.push(COULDNT_CONFIRM_SIGNING);
      if (reasons.length > 0) problem = [...new Set(reasons)].join(" ");
    }
  }
  if (problem === null) return { ok: true, warnOnly: false, reason: "" };
  if (input.mode === "manual") return { ok: true, warnOnly: true, reason: problem };
  return { ok: false, warnOnly: false, reason: problem };
}

// ---------------------------------------------------------------------------------------------
// "Send these steps to whoever set up your website"

export function shareableSteps(verdict: DomainVerdict, opts: { domain: string }): string {
  const domain = opts.domain;
  if (verdict.overall === "passes" || verdict.overall === "na") {
    return `Email setup for ${domain}: everything passes. Nothing to change.`;
  }
  if (verdict.overall === "couldnt_check" && verdict.fixes.length === 0) {
    return `Email setup for ${domain}: we couldn't check the records right now. Please try again later.`;
  }
  const lines = [
    `Email setup steps for ${domain}`,
    "",
    `Please make these changes in the DNS or email settings for ${domain}:`,
    ...verdict.fixes.map((f, i) => `${i + 1}. ${f.text}`),
    "",
    "When this is done, let me know and I'll press Check again.",
  ];
  return lines.join("\n");
}
