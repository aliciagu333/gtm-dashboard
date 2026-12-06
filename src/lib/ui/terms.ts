/**
 * Term dictionary (UI_COPY.md §3 rule 10). Screens call term('sequence') rather than
 * hard-coding the word, so plain-language mode (F-S9-09, BP-04b, D111) can swap words
 * later without touching any screen. BP-02 ships only the dictionary and term().
 */
export type TermKey = "sequence" | "cap" | "trigger" | "segment" | "pipeline";
export type TermMode = "default" | "plain";

export const DEFAULT_TERMS: Record<TermKey, string> = {
  sequence: "sequence",
  cap: "cap",
  trigger: "trigger",
  segment: "segment",
  pipeline: "pipeline",
};

export const PLAIN_TERMS: Record<TermKey, string> = {
  sequence: "follow-up emails",
  cap: "daily limit",
  trigger: "recent news",
  segment: "customer type",
  pipeline: "deals",
};

export function term(key: TermKey, mode: TermMode = "default"): string {
  return (mode === "plain" ? PLAIN_TERMS : DEFAULT_TERMS)[key];
}
