/**
 * A fixed status word with its colour AND an icon (SCREENS_SPEC §8, STYLE_TOKENS rule 3):
 * colour is never the only signal (WCAG 1.4.1), so the word and a shape always travel with it.
 */
import { statusMeta, type StatusWord as Word } from "@/lib/ui/status-words";

export function StatusWord({ word }: { word: Word }) {
  const m = statusMeta(word);
  return (
    <span className={`status status-${m.tone}`}>
      <span className="status-dot" data-icon={m.icon} aria-hidden="true" />
      <span className="status-text">{word}</span>
    </span>
  );
}
