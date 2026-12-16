"use client";

/**
 * Review helpers for one draft (BP-24): likely-edit highlights on names, numbers and claims
 * (F-S3-05) and "Compare with a similar approved draft" (F-S3-16; the control is hidden when no
 * approved draft is similar enough). Used by the review deck for each card.
 */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import { likelyEditSpans } from "@/lib/review/highlights";
import type { DiffPart } from "@/lib/review/similar";

export function HighlightedDraft({ text }: { text: string }) {
  const spans = likelyEditSpans(text);
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.start > at) parts.push(text.slice(at, s.start));
    parts.push(
      <mark key={s.start} className="likely-edit" title={`Check this ${s.kind}`}>
        {text.slice(s.start, s.end)}
      </mark>,
    );
    at = s.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <p className="wrap draft-text">{parts}</p>;
}

export function SimilarDiff({ db, ws, stepId }: { db: Db; ws: string; stepId: string }) {
  const [diff, setDiff] = useState<DiffPart[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    void (async () => {
      const d = await (await import("@/lib/review/similar")).similarApprovedDiff(db, ws, { stepId });
      setDiff(d?.parts ?? null);
    })();
  }, [db, ws, stepId]);
  if (!diff) return null;
  return (
    <div>
      <button type="button" className="btn" data-contract="DIFF.show" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the comparison" : "Compare with a similar approved draft"}
      </button>
      {open ? (
        <p className="wrap draft-text">
          {diff.map((p, i) =>
            p.op === "same" ? (
              <span key={i}>{p.text}</span>
            ) : p.op === "add" ? (
              <ins key={i}>{p.text}</ins>
            ) : (
              <del key={i}>{p.text}</del>
            ),
          )}
        </p>
      ) : null}
    </div>
  );
}
