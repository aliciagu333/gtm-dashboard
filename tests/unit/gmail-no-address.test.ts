// D270 (Tier 1, GMAIL.connect): when Google shares no address, nothing can be checked against the
// founder's mailbox, so neither connecting nor renewing may accept the token.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { ownerCtx } from "../support/stage";
import { SendingController } from "@/lib/app/sending";
import { fakeGmailConsent } from "@/lib/app/fakes-gmail";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function controller() {
  db = await openMemoryDb();
  const ctx = await ownerCtx(db);
  return new SendingController({ db, ctx, getToken: () => null, nowMs: () => 1_800_000_000_000, zone: "UTC", deviceId: "d1", deviceName: "test" });
}

describe("Gmail access with no address (D270)", () => {
  it("connect refuses it, says why, and saves no mailbox", async () => {
    const c = await controller();
    const r = await c.connect(fakeGmailConsent("success"), null, null);
    expect(r).toMatchObject({ ok: false, code: "no_address" });
    expect((await db!.query("select 1 from mailboxes")).rows).toHaveLength(0);
  });

  it("renew refuses it, so another account's token is never taken for the mailbox", async () => {
    const c = await controller();
    expect(await c.connect(fakeGmailConsent("success"), "founder@gmail.com", null)).toMatchObject({ ok: true });
    expect(await c.renew(fakeGmailConsent("success"), null)).toMatchObject({ ok: false, code: "no_address" });
  });
});
