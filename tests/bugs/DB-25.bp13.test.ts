// DB-25 re-test (home BP-01a): no DELETE, UPDATE or TRUNCATE on the opt-out records, for any role,
// enforced by triggers: suppression_global, opt_out_events and opt-out rows of workspace_dnc.
import { describe, expect, it, afterEach } from "vitest";
import { createSuppressor } from "@/lib/suppression/suppress";
import { handleReplyText } from "@/lib/optout/inbound";
import { pauseForWrongPerson, onAskForOwnerSent } from "@/lib/optout/wrong-person";
import { openMemoryDb, type Db } from "../support/db";
import { T0, wsOf, count, seedPerson } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-25 opt-out records cannot be deleted (BP-13 re-test)", () => {
  it("suppression_global refuses delete, update and truncate", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    await createSuppressor(d).suppress(ws, { email: "jo@acme.example" }, "reply_opt_out");
    await expect(d.query("delete from suppression_global")).rejects.toThrow();
    await expect(d.query("update suppression_global set first_seen_at = now()")).rejects.toThrow();
    await expect(d.query("truncate suppression_global")).rejects.toThrow();
    expect(await count(d, "select 1 from suppression_global")).toBe(1);
  });
  it("opt_out_events and workspace_dnc rows cannot be deleted", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d);
    await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", text: "unsubscribe", receivedAtMs: T0 });
    const q = await seedPerson(d, { email: "lee@harbor.example", name: "Lee Park" });
    await pauseForWrongPerson(d, q.ws, q.personId, T0);
    await onAskForOwnerSent(d, q.ws, q.personId, T0);
    await expect(d.query("delete from opt_out_events")).rejects.toThrow();
    await expect(d.query("delete from workspace_dnc")).rejects.toThrow();
    expect(await count(d, "select 1 from opt_out_events")).toBe(1);
    expect(await count(d, "select 1 from workspace_dnc")).toBe(1);
  });
});
