"use client";

/** Today → Needs you: "Next 24 hours" (SCREENS_SPEC §1, D253). Number: meetings starting in the
 * next 24 hours; status: the first one's time and company; action: open Meetings. With none due it
 * stays in the strip as a quiet cell, so the strip keeps its four places. Reads only. */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { UpcomingMeeting } from "@/lib/meetings/prep";
import { NameText } from "@/components/ds/NameText";

export function Next24hCell({ db, ws, nowMs, zone }: { db: Db; ws: string; nowMs: () => number; zone: string }) {
  const [list, setList] = useState<UpcomingMeeting[] | null>(null);
  useEffect(() => {
    let off = false;
    void (async () => {
      const { nextDayMeetings } = await import("@/lib/meetings/prep");
      const rows = await nextDayMeetings(db, ws, nowMs(), zone);
      if (!off) setList(rows);
    })().catch(() => {
      if (!off) setList([]);
    });
    return () => {
      off = true;
    };
  }, [db, ws, nowMs, zone]);
  if (!list) return null;
  const first = list[0];
  return (
    <div className={list.length ? "needs-cell" : "needs-cell needs-cell-quiet"}>
      <span className="label">Next 24 hours</span>
      <p className="needs-num">{list.length}</p>
      <p className="needs-status wrap">
        {first ? (
          <>
            {first.when} <NameText text={first.company} />
          </>
        ) : (
          "No meetings in the next 24 hours"
        )}
      </p>
      <a href="/meetings" className="link-action" data-contract="CMP.glance.action">
        Open meetings
      </a>
    </div>
  );
}
