/**
 * Evidence list (F-X-13). Each short fact that supports the decision, with an optional
 * source chip. Facts are untrusted/model-written, so they render through PlainText (BR-8).
 */
import { PlainText } from "@/lib/ui/plain-text";
import { SourceChip } from "./SourceChip";

export interface EvidenceItem {
  text: string;
  source?: string;
}

export function EvidenceList({ items }: { items: EvidenceItem[] }) {
  return (
    <ul className="evidence">
      {items.map((it, i) => (
        <li key={i} className="evidence-item wrap">
          <PlainText>{it.text}</PlainText>
          {it.source ? (
            <>
              {" "}
              <SourceChip label={it.source} />
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
