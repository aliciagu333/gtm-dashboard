"use client";

/** BP-14 Today → Needs you: "LinkedIn to send" (SCREENS_SPEC §1): the number to paste, "You
 * press Send" and Open list. Hidden until there is something to paste. */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import { needsYouCell, linkedinTablesReady, type NeedsYouCell } from "@/lib/linkedin/list";

export function LinkedInCell({ db, ws, nowMs, onCount }: { db: Db; ws: string; nowMs: () => number; onCount?: (n: number) => void }) {
  const [cell, setCell] = useState<NeedsYouCell | null>(null);
  useEffect(() => {
    let off = false;
    void (async () => {
      if (!(await linkedinTablesReady(db))) return;
      const c = await needsYouCell(db, ws, { nowMs: nowMs() });
      if (!off) {
        setCell(c);
        onCount?.(c.count);
      }
    })();
    return () => {
      off = true;
    };
  }, [db, ws, nowMs, onCount]);
  if (!cell || cell.count === 0) return null;
  return (
    <div className="needs-cell">
      <div className="needs-cell-head">
        <span className="label">{cell.label}</span>
      </div>
      <p className="needs-num">{cell.count}</p>
      <p className="needs-status wrap">{cell.status}</p>
      <a href="/linkedin" className="link-action" data-contract="CMP.glance.action">
        {cell.action}
      </a>
    </div>
  );
}
