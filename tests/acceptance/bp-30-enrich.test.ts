// BP-30 acceptance: bring-your-own data APIs (F-S2-12, GC-G1, GC-G3, D630). No vendor is cleared, so
// production lists none; the logic is proven against a fixture vendor injected by the test.
//
// Seams (D633):
//   @/lib/enrich/vendors  PRODUCTION_VENDORS (empty)
//   @/lib/enrich/actions  saveVendorKey(db, ctx, { vendorId, key }, { vendors, keyBackend });
//                         runEnrichment(db, ctx, { accountIds, vendorId, estimateSeen?, nowMs }, { vendors, keyBackend })
//                         -> { ok, code?, estimate?, message? }
//   tooling/checks/enrich-import.mjs scanEnrichImports({ root, paths? }) -> { ok, violations }
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { ROOT, fixture } from "../support/helpers";
import { T0, count, ownerCtx, seedAccount, tablesContaining } from "../support/later";
import { createFixtureVendor, FIXTURE_VENDOR_ID, GOOD_KEY } from "../support/vendor";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { PRODUCTION_VENDORS } from "@/lib/enrich/vendors";
import { saveVendorKey, runEnrichment } from "@/lib/enrich/actions";
import { scanEnrichImports } from "../../tooling/checks/enrich-import.mjs";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("enrichment with the founder's own key (F-S2-12, D630)", () => {
  // @spec: prompts/BP-30-later-data-meetings.md "Given the production vendor list Then it is empty; Given the fixture vendor Then enrichment needs the founder's key and an estimate, never re-runs automatically, drops LinkedIn-pointing fields, and a wrong key reserves no cost (F-S2-12, GC-G1)."
  it("production has no vendor and a key for an unknown vendor is refused", async () => {
    expect(PRODUCTION_VENDORS).toEqual([]);
    db = await openMemoryDb();
    const a = await seedAccount(db);
    const keyBackend = memoryBackend();
    const r = await saveVendorKey(db, ownerCtx(a.ws), { vendorId: FIXTURE_VENDOR_ID, key: GOOD_KEY }, { vendors: PRODUCTION_VENDORS, keyBackend });
    expect(r).toMatchObject({ ok: false });
    const run = await runEnrichment(db, ownerCtx(a.ws), { accountIds: [a.accountId], vendorId: FIXTURE_VENDOR_ID, estimateSeen: true, nowMs: T0 }, { vendors: PRODUCTION_VENDORS, keyBackend });
    expect(run).toMatchObject({ ok: false });
  });

  // @spec: prompts/BP-30-later-data-meetings.md "Given the fixture vendor Then enrichment needs the founder's key and an estimate, never re-runs automatically, drops LinkedIn-pointing fields, and a wrong key reserves no cost (F-S2-12, GC-G1)."
  it("needs a key, then an estimate; stores sourced evidence as vendor:fixture without LinkedIn fields; never runs twice", async () => {
    db = await openMemoryDb();
    const a = await seedAccount(db, { domain: "acme-enrich.example.com" });
    const vendor = createFixtureVendor({ linkedinFields: true });
    const deps = { vendors: [vendor], keyBackend: memoryBackend() };
    const args = { accountIds: [a.accountId], vendorId: vendor.id, nowMs: T0 };
    expect(await runEnrichment(db, ownerCtx(a.ws), { ...args, estimateSeen: true }, deps)).toMatchObject({ ok: false, code: "no_key" });
    expect((await saveVendorKey(db, ownerCtx(a.ws), { vendorId: vendor.id, key: GOOD_KEY }, deps)).ok).toBe(true);
    expect(await tablesContaining(db, GOOD_KEY)).toEqual([]);
    const est = await runEnrichment(db, ownerCtx(a.ws), args, deps);
    expect(est).toMatchObject({ ok: false, code: "needs_estimate" });
    expect(est.estimate).toMatchObject({ accounts: 1 });
    expect(vendor.calls).toHaveLength(0);
    const ok = await runEnrichment(db, ownerCtx(a.ws), { ...args, estimateSeen: true }, deps);
    expect(ok.ok).toBe(true);
    expect(vendor.calls).toHaveLength(1);
    expect(await count(db, "select * from sources where provenance = $1", [`vendor:${vendor.id}`])).toBeGreaterThanOrEqual(1);
    expect(await count(db, "select * from evidence_claims c join sources s on s.id = c.source_id where s.provenance = $1", [`vendor:${vendor.id}`])).toBeGreaterThanOrEqual(1);
    expect(await tablesContaining(db, "linkedin.com")).toEqual([]);
    const again = await runEnrichment(db, ownerCtx(a.ws), { ...args, estimateSeen: true, nowMs: T0 + 1000 }, deps);
    expect(again).toMatchObject({ ok: false, code: "already_run" });
    expect(vendor.calls).toHaveLength(1);
  });

  // @spec: prompts/BP-30-later-data-meetings.md "Given the fixture vendor Then enrichment needs the founder's key and an estimate, never re-runs automatically, drops LinkedIn-pointing fields, and a wrong key reserves no cost (F-S2-12, GC-G1)."
  it("a wrong key says 'Key not accepted', reserves no cost and is not retried; over the cap is refused before any call", async () => {
    db = await openMemoryDb();
    const a = await seedAccount(db);
    const vendor = createFixtureVendor();
    const deps = { vendors: [vendor], keyBackend: memoryBackend() };
    await saveVendorKey(db, ownerCtx(a.ws), { vendorId: vendor.id, key: "fx-wrong" }, deps);
    const spent = await db.query<{ s: string }>("select coalesce(sum(cost_usd), 0)::text as s from agent_runs");
    const r = await runEnrichment(db, ownerCtx(a.ws), { accountIds: [a.accountId], vendorId: vendor.id, estimateSeen: true, nowMs: T0 }, deps);
    expect(r).toMatchObject({ ok: false, message: "Key not accepted" });
    expect(vendor.calls).toHaveLength(1);
    expect((await db.query<{ s: string }>("select coalesce(sum(cost_usd), 0)::text as s from agent_runs")).rows[0].s).toBe(spent.rows[0].s);
    expect(await count(db, "select * from jobs")).toBe(0);
    // D634: the cap column holds cents (numeric(10,2), > 0), so 0.0001 is refused by the database;
    // the smallest cap is $0.01, and two accounts at $0.01 each are over it.
    await db.query("update workspaces set cost_cap_usd = 0.01 where id = $1", [a.ws]);
    const b = await seedAccount(db);
    const c = await seedAccount(db);
    await saveVendorKey(db, ownerCtx(a.ws), { vendorId: vendor.id, key: GOOD_KEY }, deps);
    expect(await runEnrichment(db, ownerCtx(a.ws), { accountIds: [b.accountId, c.accountId], vendorId: vendor.id, estimateSeen: true, nowMs: T0 }, deps)).toMatchObject({ ok: false, code: "over_cap" });
    expect(vendor.calls).toHaveLength(1);
  });

  // @spec: docs/DECISIONS.md "\"Never re-runs\" is enforced by a unique key (account, vendor, kind) plus a lint that the adapter is importable only from the ENRICH.run action, so no job or timer can call it"
  it("the adapter is importable only from the ENRICH.run action (planted job import is caught)", () => {
    expect(scanEnrichImports({ root: ROOT, paths: [fixture("enrich-from-job.ts")] }).ok).toBe(false);
    expect(scanEnrichImports({ root: ROOT }).ok).toBe(true);
  });
});
