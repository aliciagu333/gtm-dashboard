/**
 * The opt-out pieces every email carries (GC-D6 §0, EM-43) and the code-only opt-out detector
 * the reply check runs (GC-D6, EM-71). Browser-first: the unsubscribe link is a `mailto:` to the
 * founder's own address with the fixed subject "unsubscribe", plus a visible "Reply STOP or
 * click unsubscribe" line. No https link, no List-Unsubscribe-Post (Gmail's one-click rule is for
 * bulk senders). Detection is plain code: no AI, no network.
 */
import { optOutNet as codeNet } from "../optout/net";

/** The fixed subject of the mailto unsubscribe link. */
export const UNSUBSCRIBE_SUBJECT = "unsubscribe";

/** The visible opt-out line in every email body. */
export const OPT_OUT_LINE = "Reply STOP or click unsubscribe";

function bareAddress(from: string): string {
  const a = from.trim();
  if (!a || /[\s<>?&\r\n]/.test(a) || !/^[^@]+@[^@]+$/.test(a)) {
    throw new Error("The opt-out link needs the sender's plain email address.");
  }
  return a;
}

/** `mailto:{from}?subject=unsubscribe` */
export function unsubscribeMailto(from: string): string {
  return `mailto:${bareAddress(from)}?subject=${UNSUBSCRIBE_SUBJECT}`;
}

/** The List-Unsubscribe header value: `<mailto:{from}?subject=unsubscribe>` (the only value). */
export function listUnsubscribeHeader(from: string): string {
  return `<${unsubscribeMailto(from)}>`;
}

/** The visible footer line with the working mailto link. */
export function optOutFooter(from: string): string {
  return `${OPT_OUT_LINE}: ${unsubscribeMailto(from)}`;
}

export interface OptOutVerdict {
  optOut: boolean;
  /** "subject": the mailto link's fixed subject; "keyword": STOP / remove me / unsubscribe. */
  by: "subject" | "keyword" | null;
}

/** Drop what the prospect quoted from our own email (our footer says "STOP" and "unsubscribe"). */
function ownWords(body: string): string {
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    const t = line.trim();
    if (/^-{2,}\s*original message\s*-{2,}$/i.test(t)) break;
    if (/^on\b.*\bwrote:$/i.test(t)) break;
    if (/^from:\s/i.test(t) && out.length > 0) break; // forwarded/quoted header block
    if (t.startsWith(">")) continue;
    out.push(line);
  }
  return out
    .join("\n")
    .split(OPT_OUT_LINE)
    .join(" ")
    .replace(/mailto:[^\s>]+\?subject=unsubscribe/gi, " ");
}

const REPLY_PREFIX = /^\s*((re|fw|fwd|aw|sv|wg)\s*:\s*)+/i;

/** STOP as an instruction: the whole message is "stop" (any case, punctuation allowed), the
 * word written in capitals, a message that starts with "(please) stop", or "stop emailing /
 * sending / contacting ..." anywhere. A lower-case "stop" inside a sentence ("don't stop", "non-stop") is
 * ordinary language and does not count. */
function saysStop(text: string): boolean {
  if (/^[\s\p{P}]*stop[\s\p{P}]*$/iu.test(text)) return true;
  if (/(^|[^A-Za-z-])STOP(?![A-Za-z-])/.test(text)) return true;
  // D443: when in doubt, opt out. "please stop emailing me", "stop sending", "stop contacting us"
  // are opt-outs in any case; a missed opt-out is the costly error, an extra one is not.
  return /\bstop\s+(e-?mail|emailing|sending|contacting|messaging|writing|reaching)/i.test(text) || /^[\s\p{P}]*(please\s+)?stop\b/iu.test(text);
}

function hasKeyword(text: string): boolean {
  if (!text.trim()) return false;
  if (saysStop(text)) return true;
  if (/\bremove\s+me\b/i.test(text)) return true;
  if (/\bunsubscribe\b/i.test(text)) return true;
  // BP-13 (EM-45): the wider opt-out net ("take me off", "don't contact me", "opt out"...).
  return codeNet(text).optOut;
}

/** Code-only opt-out detection for one reply (Inbox or Spam alike). */
export function detectOptOut(msg: { subject?: string | null; body?: string | null }): OptOutVerdict {
  const subject = (msg.subject ?? "").trim();
  if (subject.toLowerCase() === UNSUBSCRIBE_SUBJECT) return { optOut: true, by: "subject" };
  const bareSubject = subject.replace(REPLY_PREFIX, "");
  if (hasKeyword(ownWords(msg.body ?? "")) || hasKeyword(bareSubject)) return { optOut: true, by: "keyword" };
  return { optOut: false, by: null };
}

/** BP-13 (EM-45, D472): the code keyword net every reply passes before any AI triage, at its home
 * in src/lib/optout/net.ts; re-exported here beside the other opt-out pieces. */
export { optOutNet, type NetResult } from "../optout/net";
