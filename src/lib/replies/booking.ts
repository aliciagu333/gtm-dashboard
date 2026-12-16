/**
 * The booking link a meeting-request draft carries (agent 10, F-S5-04). A link passed in by the
 * caller wins (tests, a fixed link); otherwise BP-16's per-prospect link from Settings → Booking.
 * No saved link = null, and the drafter writes "[add your booking link]".
 */
import type { Db } from "../db/open";
import type { ReplyIntent } from "../contracts/enums";
import { bookingLinkFor, bookingUrlOf } from "../booking/actions";

export async function bookingUrlForDraft(
  db: Db,
  o: { ws: string; personId: string | null; intent: ReplyIntent | null; given: string | null },
): Promise<string | null> {
  if (o.given) return o.given;
  if (o.intent !== "meeting_request") return null;
  try {
    const { url } = await bookingUrlOf(db, o.ws);
    if (!url) return null;
    return o.personId ? await bookingLinkFor(db, { ws: o.ws, personId: o.personId }) : url;
  } catch {
    return null;
  }
}
