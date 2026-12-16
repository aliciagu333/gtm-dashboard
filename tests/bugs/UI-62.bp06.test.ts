import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { personOn, researchedAccount } from "../support/account-page";
import { readAccountPage } from "@/lib/accounts/page";

// UI-62 (re-tested at BP-06; home BP-05b): zero-width and bidi characters in scraped company
// and person names never reach the account page; names are NFC-normalized.
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const CONTROLS = /[​‎‏‪-‮⁠⁦-⁩﻿]/;

describe("UI-62 names on the account page", () => {
  it("a company named with U+202E and a person with a zero-width space display clean", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-62 "Given a name with U+202E, then it renders isolated and dedup matches"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed", { name: "‮Acme​" });
    await personOn(db, s.ctx, s.accountId, { name: "José Lee​", email: "jose@acme.example" });
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.company).toBe("Acme");
    expect(page.people[0].name).toBe("José Lee");
    // D384: the scraped parts carry no control characters; `line` adds its own isolates on purpose (UI-93).
    expect(JSON.stringify({ company: page.company, people: page.people.map((p) => ({ ...p, line: undefined })) })).not.toMatch(CONTROLS);
  });
});
