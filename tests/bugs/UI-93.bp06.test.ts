import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { personOn, researchedAccount } from "../support/account-page";
import { readAccountPage } from "@/lib/accounts/page";

// UI-93 (re-tested at BP-06; home BP-05b, also BP-15): a right-to-left person or company name
// does not reorder the plain-text card line "{Name} · {Company}": each part is isolated.
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-93 mixed-direction person lines on the account page", () => {
  it("an Arabic person at a Hebrew-named company: the line isolates each name", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-93 "When rendered in the card and subject, Then the visual order matches the snapshot"
    db = await openMemoryDb();
    const company = "שלום בע\"מ";
    const person = "سارة علي";
    const s = await researchedAccount(db, "seed", { name: company });
    await personOn(db, s.ctx, s.accountId, { name: person, email: "sara@acme.example" });
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.people[0].line).toBe(`⁨${person}⁩ · ⁨${company}⁩`);
  });
});
