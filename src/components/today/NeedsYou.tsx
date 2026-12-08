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
  approve: "To review",
};

export function NeedsYou({ db, ws, nowMs }: { db: Db; ws: string; nowMs: () => number }) {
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
  const cells = (needs?.cells ?? []).filter((c) => c.count > 0);
  if (!cells.length) return <p className="empty-status">All clear</p>;
  return (
    <div className="deck-card-actions">
      {cells.map((c) => (
        <Button
          key={c.id}
          contract="TODAY.needs.cell"
          onClick={() => document.querySelector<HTMLElement>("[aria-label='Review accounts']")?.focus()}
        >
          {`${CELL_LABEL[c.id]}: ${c.count}${c.doFirst ? " · Do first" : ""}`}
        </Button>
      ))}
    </div>
  );
}
