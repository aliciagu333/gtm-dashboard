/**
 * An untrusted name (company or person), cleaned and direction-isolated (UI-62, UI-93):
 * NFC, zero-width and bidi controls removed, rendered in <bdi dir="auto"> so right-to-left or
 * mixed text cannot reorder the line around it. A name that is empty after cleaning shows a
 * placeholder, never an empty cell.
 */
import { displayName } from "@/lib/ui/names";

export const NO_NAME = "No name";

export function NameText({ text, fallback = NO_NAME, className }: { text: string; fallback?: string; className?: string }) {
  const name = displayName(text);
  return (
    <bdi dir="auto" className={className}>
      {name || fallback}
    </bdi>
  );
}
