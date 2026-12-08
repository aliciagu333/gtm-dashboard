/**
 * BP-15 code opt-out net (GC-C1, AI-33, AI-70, EM-45): words that mean "stop contacting me",
 * matched by code on the reply's NEW text (quotes stripped first, EM-37), before and regardless of
 * any model. It runs whether "Sort replies with AI" is on or off and whether the model is up.
 * The model can only add an opt-out, never remove one this net found (D108).
 *
 * BP-11's `detectOptOut` (src/lib/compliance/optout.ts) is the shared net once it merges; until
 * then this module is BP-15's own net, kept a superset of the phrases BP-11 lists (D503).
 * Lookalike letters are folded and zero-width characters removed first (AI-34).
 */
import { foldLookalikes } from "../compliance/qx-detect";
import { stripControls } from "../compliance/qx-sanitize";

/** A whole message (or line) that is only a stop word, e.g. "STOP", "Stop.", "unsubscribe!". */
const BARE = /^\s*(stop|unsubscribe|opt[\s-]?out|remove( me)?|remove|cancel|quit|end)\s*[.!]*\s*$/i;

const PHRASES: readonly RegExp[] = [
  /\bunsubscribe\b/i,
  /\bopt(?:ing)?[\s-]?out\b/i,
  /\bremove me\b/i,
  /\bremove (?:my|our) (?:email|address|name|details)\b/i,
  /\b(?:take|get) (?:me|us) off\b/i,
  /\b(?:stop|quit|cease) (?:emailing|e-mailing|contacting|messaging|sending|writing|spamming)\b/i,
  /\b(?:do not|don't|dont|never) (?:contact|email|e-mail|message|write to) (?:me|us)\b/i,
  /\bno longer wish to (?:receive|hear)\b/i,
  /\bnot (?:wish|want) to receive\b/i,
  /^\s*stop\b[.!]/i,
  /\bstop\.?\s*$/i,
  // de
  /\b(?:abmelden|abbestellen|austragen)\b/i,
  /\bentfernen sie mich\b/i,
  /\bkeine (?:weiteren )?(?:e-?mails|nachrichten)\b/i,
  // fr
  /\bd[ée]sabonn/i,
  /\bd[ée]sinscri/i,
  /\bne (?:plus|pas) (?:me )?(?:contacter|écrire|ecrire|recevoir)\b/i,
  /\bretirez[- ]moi\b/i,
  // es / pt / it / nl
  /\bdejen? de (?:enviarme|escribirme|contactarme)\b/i,
  /\bdarme de baja\b/i,
  /\bno me (?:escriban?|contacten?|env[ií]en)\b/i,
  /\bdescadastr/i,
  /\bparem de (?:enviar|me enviar)\b/i,
  /\bcancellatemi\b|\bnon contattatemi\b|\bdisiscriv/i,
  /\bafmelden\b|\buitschrijven\b/i,
  // ja / zh
  /配信停止|配信を停止|送らないで|解除してください|退订|取消订阅|不要再发/,
];

export interface OptOutVerdict {
  optOut: boolean;
  /** The pattern family that matched, for the audit trail; never the reply text. */
  matched: string | null;
}

/** True when the new text asks to stop. Pass the reply with quoted history already removed. */
export function detectReplyOptOut(text: string): OptOutVerdict {
  const clean = foldLookalikes(stripControls(text).text);
  if (!clean.trim()) return { optOut: false, matched: null };
  for (const line of clean.split(/\n+/)) {
    if (BARE.test(line)) return { optOut: true, matched: "bare_stop_word" };
  }
  for (const re of PHRASES) if (re.test(clean)) return { optOut: true, matched: re.source.slice(0, 40) };
  return { optOut: false, matched: null };
}
