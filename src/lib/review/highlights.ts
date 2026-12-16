/**
 * Likely-edit highlights (BP-24, F-S3-05, D574): the parts of a draft a founder most often
 * changes, so review starts there: names (people, companies, places, months), numbers (counts,
 * money, percentages, dates) and claims (what happened or what usually happens). Plain pattern
 * rules, no model call; the E8 eval measures how much of the founder's editing they cover.
 */
export type HighlightKind = "name" | "number" | "claim";

export interface Span {
  start: number;
  end: number;
  kind: HighlightKind;
}

const NUMBER = /(?:[$€£]\s?)?\d[\d,.]*(?:\s?(?:%|k|m|x|hours?|days?|weeks?|months?|people|clinics|engineers|percent))?/gi;
const NUMBER_WORDS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|dozen|hundred|thousand|half|twice|double|triple)\b/gi;
const CLAIM =
  /\b(?:grew|grown|doubled|tripled|cut|cuts|raised|launched|hiring|hired|moved|switched|acquired|expanded|opened|closed|announced|said|says|lose|loses|spend|spends|save|saved|usually|typically|often|always|never|most|seed|series\s+[a-d]|ipo)\b/gi;
const CAPITALIZED = /\b[A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z'’-]+)*/g;
/** Capitalized words that are just the start of a sentence or a greeting, not a name. */
const COMMON = new Set(
  "Hi Hello Hey Dear Thanks Thank Best Cheers Regards I We You Your Our The A An It Its This That These Those Teams Team Customers Most Worth Would Could Can Do Does Is Are Was Were Saw Congrats Quick Just If When Since After Before Not No Yes Happy Looking And But Or So".split(
    " ",
  ),
);

function collect(text: string, re: RegExp, kind: HighlightKind, out: Span[], keep?: (m: string) => boolean): void {
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    if (keep && !keep(m[0])) continue;
    out.push({ start: m.index, end: m.index + m[0].length, kind });
  }
}

export function likelyEditSpans(text: string): Span[] {
  if (!text || !text.trim()) return [];
  const raw: Span[] = [];
  collect(text, NUMBER, "number", raw, (m) => /\d/.test(m));
  collect(text, NUMBER_WORDS, "number", raw);
  collect(text, CLAIM, "claim", raw);
  CAPITALIZED.lastIndex = 0;
  for (let m = CAPITALIZED.exec(text); m; m = CAPITALIZED.exec(text)) {
    // Drop leading common words ("Hi Dana" keeps "Dana"; "Teams" alone is dropped).
    const words = m[0].split(/\s+/);
    let offset = 0;
    while (words.length && COMMON.has(words[0])) offset += words.shift()!.length + 1;
    if (!words.length) continue;
    const start = m.index + offset;
    raw.push({ start, end: start + words.join(" ").length, kind: "name" });
  }
  // Merge overlaps (the first kind wins), sorted by position.
  raw.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Span[] = [];
  for (const s of raw) {
    const last = out[out.length - 1];
    if (last && s.start < last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}
