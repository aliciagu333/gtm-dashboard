// EM-44 (BP-13): suppression is instant and not cached. Per founder by design (D118): one
// database, no workspace in the key, so an opt-out written from one workspace blocks a send from
// another at once. Addresses are normalised by case and spaces; Gmail dots are not stripped for
// non-gmail domains.
import { describe, expect, it, afterEach } from "vitest";
import { createSuppressor } from "@/lib/suppression/suppress";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-44 suppression global (per founder) and instant", () => {
  it("a checker made before the opt-out sees it at once from another workspace (no cache)", async () => {
    const d = (db = await openMemoryDb());
    const checker = createSuppressionChecker(d);
    expect(await checker.isSuppressed("ws_B", { email: "jo@acme.example" })).toBe(false);
    // v1 holds one workspace per founder (D118); "ws_B" stands for any other workspace label.
    await createSuppressor(d).suppress(await wsOf(d), { email: " JO@Acme.example" }, "reply_opt_out");
    expect(await checker.isSuppressed("ws_B", { email: "jo@acme.example" })).toBe(true);
  });
  it("dots are kept for non-gmail domains: j.o@acme.example is a different address", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    await createSuppressor(d).suppress(ws, { email: "jo@acme.example" }, "reply_opt_out");
    expect(await createSuppressionChecker(d).isSuppressed(ws, { email: "j.o@acme.example" })).toBe(false);
  });
});
