/**
 * E2E-only booking fixtures (BP-16). Loaded with import() only when Playwright set
 * window.__GTM_E2E__ outside a production build. Seeds accounts that are in sequence (the outbox
 * stands in for sequence steps until BP-07, D512) and puts booking-tool emails or calendar
 * invitations into the in-browser fake Gmail, so the real Gmail check captures them.
 * Nothing here is a real person or a real email.
 */
import type { Db } from "@/lib/db/open";
import type { FakeGmail } from "@/fakes/gmail";
import { BOOKING_TOOLS, type BookingToolId } from "@/lib/booking/tools";

export interface FakeInboxItem {
  booking?: BookingToolId;
  kind?: "new" | "cancelled" | "rescheduled";
  /** "prospect:N" (the seeded contact of account N), "personal" (matches no one), "self-test". */
  invitee: string;
  dkim?: "pass" | "none" | "fail";
  invitation?: boolean;
}

export interface BookingE2EConfig {
  seedInSequence?: number;
  fakeGmailInbox?: FakeInboxItem[];
  bookingLink?: string;
}

const DAY = 86_400_000;
let seq = 0;

function icsUtc(ms: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(ms)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}${p.month}${p.day}T${p.hour}${p.minute}${p.second}Z`;
}

function ics(o: { method: string; uid: string; startMs: number; invitee: string; host: string }): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//E2E fixture//EN",
    `METHOD:${o.method}`,
    "BEGIN:VEVENT",
    `UID:${o.uid}`,
    "SEQUENCE:0",
    `DTSTART:${icsUtc(o.startMs)}`,
    `DTEND:${icsUtc(o.startMs + 30 * 60_000)}`,
    "SUMMARY:30 minute chat",
    `ORGANIZER;CN=Founder:mailto:${o.host}`,
    `ATTENDEE;CN=Invitee:mailto:${o.invitee}`,
    o.method === "CANCEL" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export const e2eDomain = (n: number) => `acct${n}.example.com`;

/** Accounts in sequence (idempotent across reloads): contact dana@acctN.example.com, step 1 sent, 2 queued. */
export async function seedBookingForE2E(db: Db, ws: string, cfg: BookingE2EConfig): Promise<void> {
  if (cfg.bookingLink) {
    const { saveBookingLink } = await import("@/lib/booking/actions");
    const cur = await db.query<{ booking_url: string | null }>("select booking_url from workspaces where id = $1", [ws]);
    if (!cur.rows[0]?.booking_url) await saveBookingLink(db, { role: "owner", ws, actorId: null }, { url: cfg.bookingLink, idempotencyId: "e2e.booking.link" });
  }
  const n = cfg.seedInSequence ?? 0;
  if (!n) return;
  await db.writeOnce(`e2e.booking.seed:${ws}:${n}`, async (tx) => {
    let mailbox = (await tx.query<{ id: string }>("select id from mailboxes where workspace_id = $1 limit 1", [ws])).rows[0]?.id;
    if (!mailbox) mailbox = (await tx.query<{ id: string }>("insert into mailboxes (workspace_id, address) values ($1, 'founder@example.com') returning id", [ws])).rows[0].id;
    for (let i = 0; i < n; i++) {
      const domain = e2eDomain(i);
      const acc = (await tx.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id", [ws, domain, `Acct ${i}`])).rows[0].id;
      const person = (await tx.query<{ id: string }>("insert into people (workspace_id, account_id, name, email) values ($1, $2, 'Dana Reyes', $3) returning id", [ws, acc, `dana@${domain}`])).rows[0].id;
      // State setup only (as tests/support/booking-seed.ts): the first-step-sent guard is BP-12b's.
      await tx.query("set local session_replication_role = replica");
      await tx.query("update accounts set status = 'in_sequence' where id = $1", [acc]);
      await tx.query("set local session_replication_role = default");
      for (let s = 1; s <= 3; s++) {
        await tx.query(
          `insert into sends (workspace_id, mailbox_id, person_id, account_id, kind, status, send_key, message_id, recipient)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [ws, mailbox, person, acc, s === 1 ? "first_touch" : "follow_up", s === 1 ? "sent" : "queued", `e2e:${acc}:${s}`, `<e2e-${acc}-${s}@example.com>`, `dana@${domain}`],
        );
      }
    }
  });
}

/** One booking-tool email or invitation, as the tool's mail server would deliver it. */
export function deliverFakeBooking(fake: FakeGmail, item: FakeInboxItem, o: { nowMs: number; founder: string }): void {
  const n = ++seq;
  const invitee =
    item.invitee === "personal" ? "lee.personal@mail.example.org"
    : item.invitee === "self-test" ? o.founder.replace("@", "+booking-test@")
    : `dana@${e2eDomain(Number(item.invitee.split(":")[1] ?? 0))}`;
  const startMs = o.nowMs + 3 * DAY;
  if (item.invitation) {
    fake.deliver({
      from: "Calendar <calendar-notification@calendar.example.org>",
      subject: "Invitation: Intro call",
      body: "You have been invited to Intro call.",
      headers: { "authentication-results": "mx.google.com; dkim=pass header.i=@calendar.example.org" },
      calendar: ics({ method: "REQUEST", uid: `e2e-inv-${n}`, startMs, invitee, host: o.founder }),
    });
    return;
  }
  const tool = BOOKING_TOOLS[item.booking ?? "calendly"];
  const domain = tool.senderDomains[0];
  const kind = item.kind ?? "new";
  const subject = { new: "New Event: 30 minute chat", cancelled: "Canceled: 30 minute chat", rescheduled: "Updated: 30 minute chat" }[kind];
  const headers: Record<string, string> = {};
  if ((item.dkim ?? "pass") !== "none") headers["authentication-results"] = `mx.google.com; dkim=${item.dkim === "fail" ? "fail" : "pass"} header.i=@${tool.dkimDomains[0]}`;
  fake.deliver({
    from: `${tool.label} <notifications@${domain}>`,
    subject,
    body: `${subject}\n\nInvitee: ${invitee}\n`,
    headers,
    calendar: ics({ method: kind === "cancelled" ? "CANCEL" : "REQUEST", uid: `e2e-bk-${n}`, startMs, invitee, host: o.founder }),
  });
}
