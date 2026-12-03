/**
 * The fixed status words (SCREENS_SPEC §8, UI_COPY rule 7). Each always comes with its
 * colour and an icon; colour is never the only signal (STYLE_TOKENS rule 3, WCAG 1.4.1).
 */
export type Tone = "green" | "amber" | "red" | "grey";
export type StatusWord = "Ready" | "Needs you" | "Waiting" | "Paused" | "Stopped" | "Stalled" | "Done";

export const STATUS_WORDS: readonly StatusWord[] = [
  "Ready",
  "Needs you",
  "Waiting",
  "Paused",
  "Stopped",
  "Stalled",
  "Done",
] as const;

export interface StatusMeta {
  word: StatusWord;
  tone: Tone;
  icon: string;
}

const META: Record<StatusWord, { tone: Tone; icon: string }> = {
  Ready: { tone: "green", icon: "check" },
  Done: { tone: "green", icon: "check" },
  "Needs you": { tone: "amber", icon: "alert" },
  Waiting: { tone: "grey", icon: "clock" },
  Paused: { tone: "amber", icon: "pause" },
  Stopped: { tone: "red", icon: "stop" },
  Stalled: { tone: "red", icon: "alert" },
};

export function statusMeta(word: StatusWord): StatusMeta {
  return { word, ...META[word] };
}
