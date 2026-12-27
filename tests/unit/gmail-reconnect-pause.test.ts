// D277 (Tier 1, GMAIL.connect): asking Google again after a page load must not lift a pause that
// only the founder, or nothing, may lift.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { ownerCtx } from "../support/stage";
import { SendingController } from "@/lib/app/sending";
import { fakeGmailConsent } from "@/lib/app/fakes-gmail";
import { pauseMailbox } from "@/lib/mail/mailbox";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const address = "founder@gmail.com";
async function connected() {
  db = await openMemoryDb();
  const ctx = await ownerCtx(db);
  // The clock moves, so a second connect is a new action and not a repeat of the first.
  let t = 1_800_000_000_000;
  const c = new SendingController({ db, ctx, getToken: () => null, nowMs: () => (t += 1000), zone: "UTC", deviceId: "d1", deviceName: "test" });
  expect(await c.connect(fakeGmailConsent("success"), address, null)).toMatchObject({ ok: true });
  const id = (await db.query<{ id: string }>("select id from mailboxes")).rows[0].id;
  return { c, id };
}
const pause = async () => (await db!.query<{ p: string | null }>("select paused_reason as p from mailboxes")).rows[0].p;

describe("asking Google again for a connected mailbox (D277)", () => {
  it.each(["owner", "health", "kill"] as const)("leaves a %s pause in place", async (reason) => {
    const { c, id } = await connected();
    await pauseMailbox(db!, id, reason);
    expect(await c.reconnect(fakeGmailConsent("success"), address, address)).toMatchObject({ ok: true });
    expect(await pause()).toBe(reason);
  });

  it("still lifts a sign-in pause, which this is the fix for", async () => {
    const { c, id } = await connected();
    await pauseMailbox(db!, id, "needs_sign_in");
    expect(await c.reconnect(fakeGmailConsent("success"), address, address)).toMatchObject({ ok: true });
    expect(await pause()).toBeNull();
  });
});
