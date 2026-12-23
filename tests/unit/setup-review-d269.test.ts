// D269: Today keeps saying "Finish setup" while the footer's legal details are missing
// (SCREENS_SPEC §1 item 2: every unfinished setup item that stops sending), and every setup
// tracker link points at something that exists.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { idem, ownerCtx } from "../support/stage";
import { pickTraction } from "@/lib/stage/actions";
import { saveLegalIdentity } from "@/lib/legal/identity";
import { listBlockers } from "@/lib/setup/blockers";
import { TRACKER_HREF } from "@/lib/setup/tracker";
import { connectMailbox } from "@/lib/mail/mailbox";
import { GMAIL_SCOPES, SIGNIN_SCOPES } from "@/lib/auth/scopes";
import { rememberFounderAddress } from "@/lib/app/manual-view";
import { rememberTabAddress, setupAddresses } from "@/lib/setup/setup-address";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("setup blockers (D269)", () => {
  it("keeps 'Finish setup' until the legal details are saved", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") });
    const ids = async () => (await listBlockers(db!, { ws: ctx.ws, hasClaudeKey: true })).items.map((i) => i.id);
    expect(await ids()).toContain("setup");
    const saved = await saveLegalIdentity(db, ctx, {
      legalEntity: "NewCo Inc",
      postalAddress: "1 Main St, Austin TX",
      privacyUrl: "https://newco.example/privacy",
      retentionMonths: 12,
      idempotencyId: idem("legal"),
    });
    expect(saved.ok).toBe(true);
    expect(await ids()).not.toContain("setup");
  });

  it("points tracker links at places that exist", () => {
    expect(TRACKER_HREF.voice).toBe("/settings#voice-title");
    expect(TRACKER_HREF.claude_key).toBe("/setup?step=claude");
    expect(TRACKER_HREF.icp).toBe("/setup?step=step0");
  });
});

// Tier 1 (GMAIL.connect): which address setup trusts after a page load has dropped the token.
describe("setup's founder address (D269)", () => {
  const founderRows = async () => (await db!.query("select 1 from settings_local where name = 'founder_email'")).rows.length;

  it("remembers the sign-in address for this tab only, never as the send gate's founder", async () => {
    db = await openMemoryDb();
    await ownerCtx(db);
    rememberTabAddress("first@acme.example");
    expect(await founderRows()).toBe(0);
    expect(await setupAddresses(db, null)).toEqual({ expected: "first@acme.example", founder: "first@acme.example" });
  });

  it("binds Connect Gmail to the connected mailbox before anything else", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    rememberTabAddress("tab@acme.example");
    await rememberFounderAddress(db, "saved@acme.example");
    expect(await setupAddresses(db, "now@acme.example")).toEqual({ expected: "now@acme.example", founder: "saved@acme.example" });
    const c = await connectMailbox(db, ctx, { address: "box@acme.example", scopesGranted: [...SIGNIN_SCOPES, ...GMAIL_SCOPES], nowMs: 1_800_000_000_000 });
    expect(c).toMatchObject({ ok: true });
    expect(await setupAddresses(db, "now@acme.example")).toEqual({ expected: "box@acme.example", founder: "box@acme.example" });
  });
});
