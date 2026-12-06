/**
 * A small source chip next to a short evidence fact (UI_COPY v2 rule 3). It names where a
 * fact came from (e.g. "LinkedIn · Jun") in a quiet monospace tag.
 */
export function SourceChip({ label }: { label: string }) {
  return <span className="src-chip">{label}</span>;
}
