/**
 * Opt-out detection (bug AI-70, GUARDRAILS). This is a pure code keyword net with NO model
 * call, so it keeps working during a model outage — an opt-out must always be honoured
 * immediately, even when every agent is paused.
 */
const OPT_OUT_PATTERNS = [
  /\bunsubscribe\b/i,
  /\bopt[-\s]?out\b/i,
  /\bremove me\b/i,
  /\btake me off\b/i,
  /\bstop\b/i,
  /\bno longer (?:interested|wish|want)\b/i,
  /\bdo not (?:contact|email)\b/i,
  /\bdon'?t (?:contact|email) me\b/i,
];

export function isOptOut(text: string): boolean {
  return OPT_OUT_PATTERNS.some((re) => re.test(text));
}
