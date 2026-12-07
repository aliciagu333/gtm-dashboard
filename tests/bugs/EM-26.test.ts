// EM-26: Granted scopes are checked after consent: a token without gmail.send never marks the mailbox connected.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { openMemoryDb, type Db } from "../support/db";
import { interpretGmailConsent, GMAIL_CONNECT_MESSAGES } from "../../src/lib/mail/consent";
import { connectMailbox } from "../../src/lib/mail/mailbox";
import { SCOPE } from "../../src/lib/auth/scopes";
import { T0 } from "../support/mail";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-26 granular consent: a missing scope is caught on the callback", () => {
  it("a token without gmail.send is not connected and the founder is asked again", async () => {
    const r = interpretGmailConsent({ access_token: "ya29.x", expires_in: 3599, scope: `${SCOPE.profile} ${SCOPE.gmailReadonly}` }, { nowMs: T0, accountEmail: FOUNDER });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("scopes_missing");
      expect(r.message).toBe(GMAIL_CONNECT_MESSAGES.scopes_missing);
    }
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const c = await connectMailbox(db, { role: "owner", ws, actorId: null }, { address: FOUNDER, scopesGranted: [SCOPE.gmailReadonly], nowMs: T0 });
    expect(c.ok).toBe(false);
    expect(await count(db, "select count(*)::int as n from mailboxes")).toBe(0);
  });
});
