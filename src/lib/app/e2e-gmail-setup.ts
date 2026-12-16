/**
 * e2e only: the fake Gmail, the booking emails it holds and the mailbox seeds that Today and
 * Settings start from when Playwright sets window.__GTM_E2E__. Split out of GtmApp so it stays out
 * of the first-load bundle (UI-92); never loaded in normal use.
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { GoogleToken } from "@/lib/auth/token";
import type { E2EConfig } from "./fakes-bridge";

export async function setupE2EGmail(o: {
  db: Db;
  ctx: ActionContext & { ws: string };
  cfg: E2EConfig;
  nowMs: () => number;
  setToken: (t: GoogleToken) => void;
}) {
  const { db, ctx, cfg, nowMs, setToken } = o;
  const { fakeGmailTransport, seedUnknownSend } =
    await import("@/lib/app/fakes-gmail");
  const address = cfg.email ?? "founder@example.com";
  const fg = fakeGmailTransport({
    address,
    nowMs,
    watcherHeartbeatMinutesAgo: cfg.watcherHeartbeatMinutesAgo,
  });
  const gmailTransport = fg.transport;
  // BP-16: accounts in sequence and booking emails in the fake Gmail, before the first check.
  const be = await import("@/lib/app/booking-e2e");
  const bcfg =
    cfg as unknown as import("@/lib/app/booking-e2e").BookingE2EConfig;
  await be.seedBookingForE2E(db, ctx.ws, bcfg);
  for (const item of bcfg.fakeGmailInbox ?? [])
    be.deliverFakeBooking(fg.fake, item, { nowMs: nowMs(), founder: address });
  (window as unknown as { __GTM_TEST_GMAIL__?: unknown }).__GTM_TEST_GMAIL__ = {
    deliverBooking: (item: import("@/lib/app/booking-e2e").FakeInboxItem) =>
      be.deliverFakeBooking(fg.fake, item, {
        nowMs: nowMs(),
        founder: address,
      }),
  };
  if (cfg.gmailConnected) {
    const { connectMailbox } = await import("@/lib/mail/mailbox");
    const { GMAIL_SCOPES, SIGNIN_SCOPES: base } =
      await import("@/lib/auth/scopes");
    const scopes = [...new Set([...base, ...GMAIL_SCOPES])];
    const c = await connectMailbox(db, ctx, {
      address,
      scopesGranted: scopes,
      nowMs: nowMs(),
    });
    // gmailTokenMissing: as after a reload, this tab has no Gmail access until a click.
    if (!cfg.gmailTokenMissing) {
      setToken({
        accessToken: "ya29.e2e-gmail",
        scopes,
        email: address,
        expiresAtMs: nowMs() + 3_600_000,
      });
    }
    if (c.ok && c.data && cfg.gmailPaused) {
      const { pauseMailbox } = await import("@/lib/mail/mailbox");
      await pauseMailbox(db, c.data.mailboxId, cfg.gmailPaused);
    }
    if (c.ok && c.data && cfg.mailbox) {
      // BP-12a e2e: the mailbox's ramp position and limit (the ramp trigger still applies).
      const mb = cfg.mailbox;
      const mailboxId = c.data.mailboxId;
      await db.writeOnce(`e2e.seed.mailbox:${mailboxId}`, async (tx) => {
        await tx.query(
          "update mailboxes set clean_days = $2, daily_cap = $3 where id = $1",
          [mailboxId, mb.cleanDays, mb.dailyCap],
        );
      });
    }
    if (c.ok && cfg.seedUnknownSend && c.data) {
      await seedUnknownSend(db, {
        ws: ctx.ws,
        mailboxId: c.data.mailboxId,
        nowMs: nowMs(),
      });
    }
  }
  return gmailTransport;
}
