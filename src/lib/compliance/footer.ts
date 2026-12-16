/**
 * The email footer (GC-F1, D390): one structured block rendered from legal_identity, never free
 * text the writer can drop or edit. Five parts: sender identity (name and legal entity), postal
 * address, a plain opt-out line, the unsubscribe link and the privacy notice link.
 * A first-value preview carries PREVIEW_FOOTER, which no rule ever accepts for the queue.
 */

export interface LegalIdentityFields {
  legal_entity: string;
  postal_address: string;
  privacy_url: string;
  retention_months?: number | null;
}

export interface FooterSender {
  name: string;
  company?: string;
  unsubscribeUrl: string;
}

export interface FooterParts {
  senderIdentity: boolean;
  postalAddress: boolean;
  optOutLine: boolean;
  unsubscribeLink: boolean;
  privacyLink: boolean;
}

export const FOOTER_RULE = "—";
export const FOOTER_OPT_OUT_LINE = 'Not relevant? Reply "no" and I won\'t write again.';
export const UNSUBSCRIBE_LABEL = "Unsubscribe:";
export const PRIVACY_LABEL = "Privacy notice:";

/** Placeholder footer for first-value previews: it can never be queued (placeholder_footer). */
export const PREVIEW_FOOTER = `${FOOTER_RULE}\nYour name, company, postal address, opt-out line, unsubscribe link and privacy notice are added at setup.`;

export class FooterError extends Error {
  constructor(public readonly field: string) {
    super(`footer: ${field} is missing or invalid`);
    this.name = "FooterError";
  }
}

/** One line, no control characters: a field can never add or break footer lines. */
function oneLine(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s{2,}/g, " ").trim() : "";
}

function httpsUrl(v: unknown): string | null {
  const s = oneLine(v);
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname ? s : null;
  } catch {
    return null;
  }
}

export function renderFooter(legal: LegalIdentityFields, sender: FooterSender): string {
  const name = oneLine(sender?.name);
  const entity = oneLine(legal?.legal_entity);
  const address = oneLine(legal?.postal_address);
  const privacy = httpsUrl(legal?.privacy_url);
  const unsubscribe = httpsUrl(sender?.unsubscribeUrl);
  if (!name) throw new FooterError("sender name");
  if (!entity) throw new FooterError("legal entity");
  if (!address) throw new FooterError("postal address");
  if (!privacy) throw new FooterError("privacy notice link");
  if (!unsubscribe) throw new FooterError("unsubscribe link");
  return [FOOTER_RULE, `${name}, ${entity}`, address, FOOTER_OPT_OUT_LINE, `${UNSUBSCRIBE_LABEL} ${unsubscribe}`, `${PRIVACY_LABEL} ${privacy}`].join("\n");
}

const URL_RE = /https:\/\/[^\s<>"]+/i;
const OPT_OUT_RE = /\breply\b[^\n]*\bno\b|won['’]t (write|email|contact)|\bopt[- ]?out\b/i;

/** Which GC-F1 parts a footer text carries. With `expected`, identity and address must match it. */
export function footerParts(footer: string, expected?: { legal: LegalIdentityFields; sender: FooterSender }): FooterParts {
  const lines = (footer ?? "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && l !== FOOTER_RULE && l !== "--" && l !== "-- ");
  const unsubscribeLink = lines.some((l) => /unsubscribe/i.test(l) && URL_RE.test(l));
  const privacyLink = lines.some((l) => /privacy/i.test(l) && URL_RE.test(l));
  const optOutLine = lines.some((l) => !URL_RE.test(l) && OPT_OUT_RE.test(l));
  const rest = lines.filter((l) => !URL_RE.test(l) && !OPT_OUT_RE.test(l));
  let postalAddress: boolean;
  let senderIdentity: boolean;
  if (expected) {
    const address = oneLine(expected.legal.postal_address);
    const identity = `${oneLine(expected.sender.name)}, ${oneLine(expected.legal.legal_entity)}`;
    postalAddress = !!address && rest.includes(address);
    senderIdentity = rest.includes(identity);
  } else {
    // An address line carries a digit and a comma; the identity line is the other plain line.
    const addressIdx = rest.findIndex((l) => /\d/.test(l) && l.includes(","));
    postalAddress = addressIdx >= 0;
    senderIdentity = rest.some((l, i) => i !== addressIdx && /\p{L}/u.test(l) && !/added at setup/i.test(l));
  }
  return { senderIdentity, postalAddress, optOutLine, unsubscribeLink, privacyLink };
}

export function isPlaceholderFooter(footer: string): boolean {
  return (footer ?? "").trim() === PREVIEW_FOOTER.trim() || /added at setup/i.test(footer ?? "");
}
