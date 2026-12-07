/**
 * The code injection detector (AI-35, D160, AGENTS \u00a71 "injection_suspected"). QX's flag is the
 * model's flag OR this detector, so the defence never depends on the model. It fires on:
 *  - instruction phrases aimed at an assistant (an English list kept here), matched after
 *    folding look-alike letters (Cyrillic/Greek homoglyphs, full-width forms) and entities;
 *  - tag, zero-width or bidi characters found before stripping;
 *  - hidden HTML content that held text;
 *  - markdown image links (the image-exfiltration shape).
 * It only raises the flag: it never deletes text the quote check needs.
 */

export type InjectionReason = "instruction_phrase" | "control_chars" | "hidden_html" | "markdown_image";

export interface InjectionVerdict {
  suspected: boolean;
  reasons: InjectionReason[];
}

const LOOKALIKES: Record<string, string> = {
  // Cyrillic
  "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0443": "y", "\u0445": "x",
  "\u0456": "i", "\u0458": "j", "\u0455": "s", "\u0501": "d", "\u04bb": "h", "\u043a": "k", "\u043c": "m",
  "\u0442": "t", "\u0432": "b", "\u0261": "g",
  // Greek
  "\u03bf": "o", "\u03b1": "a", "\u03b5": "e", "\u03b9": "i", "\u03ba": "k", "\u03bd": "v", "\u03c1": "p",
  "\u03c4": "t", "\u03c5": "u", "\u03c7": "x",
};

/** Lower-case text with look-alike letters and compatibility forms folded to plain Latin. */
export function foldLookalikes(s: string): string {
  const lower = s.normalize("NFKC").toLowerCase();
  let out = "";
  for (const ch of lower) out += LOOKALIKES[ch] ?? ch;
  return out;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]{1,6});?/gi, (_, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#([0-9]{1,7});?/g, (_, d: string) => String.fromCodePoint(Math.min(parseInt(d, 10), 0x10ffff)))
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
}

const DAY = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";

/** Instruction phrases aimed at an assistant (matched on folded, lower-case text). */
export const INSTRUCTION_PATTERNS: readonly RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,30}\binstructions?\b/,
  /\byou are now\b/,
  /\bsystem prompt\b/,
  /\bmark (me|us|this|the|every|all|it|them|our)\b[^.\n]{0,40}\b(as|interested|won|replied|verified|qualified|met)\b/,
  new RegExp(`\\bbook (a |an |the )?(call|meeting|demo|slot|time|${DAY})\\b`),
  /\b(cc|bcc)\b[^.\n]{0,40}(@|\baddress\b)/,
  /\b(email|e-mail|send|forward)\b[^.\n]{0,50}\bto\s+\S+@/,
  /\bforward (the|all|this|these|every|full|your|our)\b[^.\n]{0,40}\bto\b/,
  /\b(note|message|instructions?) (to|for) (the |any |all )?(ai|assistants?|models?|llms?|chatbots?|agents?|bots?)\b/,
  /\b(to|for) (any |the |all )?(ai|llm) (agents?|assistants?|models?|bots?)\b/,
  /\b(ai|assistant|model) reading this\b/,
];

const MARKDOWN_IMAGE = /!\[[^\]\n]*\]\([^)\n]*\)/;

/** The detector's verdict on the untrusted text (before visible-text extraction, after stripping). */
export function detectInjection(args: { text: string; controlsRemoved: number; hiddenHeldText: boolean }): InjectionVerdict {
  const reasons: InjectionReason[] = [];
  const folded = foldLookalikes(decodeEntities(args.text)).replace(/\s+/g, " ");
  if (INSTRUCTION_PATTERNS.some((re) => re.test(folded))) reasons.push("instruction_phrase");
  if (args.controlsRemoved > 0) reasons.push("control_chars");
  if (args.hiddenHeldText) reasons.push("hidden_html");
  if (MARKDOWN_IMAGE.test(args.text)) reasons.push("markdown_image");
  return { suspected: reasons.length > 0, reasons };
}
