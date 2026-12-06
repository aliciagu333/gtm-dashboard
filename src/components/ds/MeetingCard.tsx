/**
 * Meeting card (SCREENS_SPEC §3). Labels "Say this" and Background; all person-derived text
 * goes through the one plain-text renderer (AI-31, BR-8).
 */
import { PlainText } from "@/lib/ui/plain-text";

export function MeetingCard({
  person,
  sayThis,
  background,
}: {
  person: string;
  sayThis: string;
  background: string;
}) {
  return (
    <article className="meeting card" aria-label={`Meeting with ${person}`}>
      <h3 className="meeting-person wrap">
        <PlainText>{person}</PlainText>
      </h3>
      <p className="section-label">Say this</p>
      <p className="wrap">
        <PlainText>{sayThis}</PlainText>
      </p>
      <p className="section-label">Background</p>
      <p className="wrap">
        <PlainText>{background}</PlainText>
      </p>
    </article>
  );
}
