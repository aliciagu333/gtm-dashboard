/**
 * "1 opt-out handled" on Today (STRIP.optouts, Tier 2): who opted out today and when. Opt-outs
 * and not-interested replies are handled by code and never become cards (D101). Reads only.
 */
import type { PgClient } from "../db/client";
import { loadReplies } from "./store";
import { replyIsoOf as isoOf } from "./cards";
import { localDate } from "./ooo";

export interface HandledOptOut {
  replyId: string;
  personName: string;
  company: string;
  intent: "unsubscribe" | "not_interested";
  at: string;
}

export async function optOutsHandledToday(db: Pick<PgClient, "query">, nowMs: number, zone: string): Promise<HandledOptOut[]> {
  const rows = await loadReplies(db, "r.status = 'handled' and r.intent in ('unsubscribe','not_interested')");
  const today = localDate(nowMs, zone);
  return rows
    .filter((r) => localDate(r.receivedAtMs, zone) === today)
    .map((r) => ({
      replyId: r.id,
      personName: r.personName ?? r.from,
      company: r.company ?? "",
      intent: r.intent as HandledOptOut["intent"],
      at: isoOf(r.receivedAtMs),
    }));
}
