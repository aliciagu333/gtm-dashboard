// DB-36 re-test (home BP-05a): uniqueness ignores case and spaces and treats NULLs as equal, so a
// repeated opt-out never makes a second suppression row that a later fix could miss.
import { describe, expect, it, afterEach } from "vitest";
import { createSuppressor } from "@/lib/suppression/suppress";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf, count } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-36 one suppression row per address or domain (BP-13 re-test)", () => {
  it("'Bob@X.com ' and 'bob@x.com' are one row; two domain-only rows for one domain are one row", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const s = createSuppressor(d);
    await s.suppress(ws, { email: "Bob@X.com " }, "reply_opt_out");
    await s.suppress(ws, { email: "bob@x.com" }, "unsubscribe_link");
    await s.suppress(ws, { domain: "acme.example" }, "dnc_manual");
    await s.suppress(ws, { domain: " ACME.example" }, "import");
    expect(await count(d, "select 1 from suppression_global")).toBe(2);
  });
});
