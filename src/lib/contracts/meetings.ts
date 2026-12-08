// Contract CT-W/meetings-read (D203): meetings BP-16 captures from booking emails
// (`meetings`, src/lib/meetings/read.ts). Read by BP-15 (meeting-request drafts), BP-17 (kits,
// outcomes), BP-18, BP-19, BP-26 (no-show), BP-30.
import type { MeetingStatus } from "./enums";

export interface MeetingView {
  meetingId: string;
  accountId: string | null;
  personIds: string[];
  /** UTC instant plus the attendee's IANA zone (JOB-24). */
  startsAt: string;
  zone: string;
  status: MeetingStatus;
  source: "booking_email" | "founder";
}

export interface MeetingsReader {
  between(ws: string, fromIso: string, toIso: string): Promise<MeetingView[]>;
  forAccount(ws: string, accountId: string): Promise<MeetingView[]>;
}
