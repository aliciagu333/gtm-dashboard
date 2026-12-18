"use client";
/**
 * Today's "Needs you" cells (SCREENS_SPEC §1, TODAY.needs.cell). BP-08 counts the accounts waiting
 * in the review deck; replies (BP-15), LinkedIn (BP-14) and next-24h (BP-16) fill their cells when
 * those prompts land. Empty shows "All clear". A cell moves focus to the list it counts.
 */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import { todaySections, type NeedsCell } from "@/lib/today/sections";
import { Button } from "@/components/ds/Button";

const CELL_LABEL: Record<NeedsCell["id"], string> = {
  replies: "Replies",
  linkedin: "LinkedIn to send",
  next24h: "Next 24 hours",
  approve: "Approve",
};

export function NeedsYou({
  db,
  ws,
  nowMs,
  repliesFirst = false,
  readOnly = false,
}: {
  db: Db;
  ws: string;
  nowMs: () => number;
  repliesFirst?: boolean;
  /** A Viewer sees the count but has no deck to open (SCREENS_SPEC §7, D255). */
  readOnly?: boolean;
}) {
  const [deck, setDeck] = useState(0);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void (async () => {
      const { watchDeck } = await import("@/lib/queue/deck");
      if (cancelled) return;
      stop = watchDeck(db, ws, { nowMs: nowMs() }, (v) => setDeck(v.cards.length));
    })().catch(() => setDeck(0));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [db, ws, nowMs]);

  const needs = todaySections({ blockers: [], hoursAway: 0, needs: { replies: 0, linkedin: 0, next24h: 0, approve: deck }, asks: [], deck, deals: 0, lastWeek: false }).find(
    (s) => s.id === "needs",
  );
  const cells = (needs?.cells ?? []).filter((c) => c.count > 0).map((c) => (repliesFirst ? { ...c, doFirst: false } : c));
  if (!cells.length) return null;
  return (
    <>
      {cells.map((c) => (
        <div key={c.id} className={c.doFirst ? "needs-cell needs-cell-urgent" : "needs-cell"}>
          <div className="needs-cell-head">
            <span className="label">{CELL_LABEL[c.id]}</span>
            {c.doFirst ? <span className="tag-first">Do first</span> : null}
          </div>
          <p className="needs-num" aria-hidden="true">
            {c.count}
          </p>
          <p className="needs-status">{c.count === 1 ? "1 account waits for your review" : `${c.count} accounts wait for your review`}</p>
          {readOnly ? null : (
            <Button
              contract="TODAY.needs.cell"
              primary={c.doFirst}
              onClick={() => document.querySelector<HTMLElement>("section.deck")?.focus()}
            >
              {c.id === "approve" ? `Review ${c.count}` : `Open ${CELL_LABEL[c.id].toLowerCase()}`}
            </Button>
          )}
        </div>
      ))}
    </>
  );
}
