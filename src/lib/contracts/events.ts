// Contract CT-W/events-append (D203; was CT-2): the append-only learning log (LEARNING §1).
// BP-06 creates `events` (a trigger refuses UPDATE and DELETE except erase_person()) and the
// real writer (src/lib/learning/events.ts). Written by BP-07, BP-08, BP-09, BP-15 to BP-19;
// read by BP-19 (learning) and BP-28. Append and read only: no update, no delete.

export const EVENT_TYPES = [
  "approve",
  "skip",
  "edit",
  "reply",
  "meeting",
  "qualified",
  "commitment",
  "won",
  "lost",
  "deliverability",
  "no_reply",
  "evidence_wrong",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface LearningEvent {
  type: EventType;
  accountId: string | null;
  personId: string | null;
  segmentId?: string | null;
  stage?: string | null;
  variant?: string | null;
  actor: "user" | "agent" | "system";
  /** Structured extra fields from LEARNING §1; never free text from untrusted sources (LG-3). */
  data: Record<string, string | number | boolean | null>;
  occurredAt: string;
}

export interface StoredEvent extends LearningEvent {
  id: string;
  seq: number;
}

export interface EventLog {
  append(ws: string, e: LearningEvent): Promise<{ id: string }>;
  /** Events in append order, optionally only some types. */
  list(ws: string, filter?: { types?: readonly EventType[]; accountId?: string }): Promise<StoredEvent[]>;
}
