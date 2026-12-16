// BP-24 Tier 1 (tests first): the sample workspace (F-S1-03, D571), approve/send refused in
// sample mode (GC-A1, GC-A6), and sample data kept out of backups, exports and the real
// providers. Adapted from the tests-ahead draft (a279c9f on tests-ahead/bp-24) to what runs on
// main today; the parts that need BP-07/BP-15/BP-23 live in bp-24-sample.post.test.ts
// (tests/ci-exclusions.json needsProvider).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { getAppMode, setAppMode, createModeSwitch } from "@/lib/auth/mode";
import { SAMPLE_COMPANY, seedSampleCompany, clearSampleData } from "@/lib/sample/workspace";
import { markSampleDb, isSampleDb, SampleDataError } from "@/lib/sample/guard";
import { runAction } from "@/lib/db/action";
import { BackupManager } from "@/lib/backup/manager";
import { setRealProvidersDb } from "@/lib/contracts/providers-real";
import { DEFAULT_PRIVACY_PATH, defaultPrivacyUrl } from "@/lib/public/links";
import { isReservedRecipient } from "@/lib/send-guard";

const T0 = Date.parse("2026-12-21T15:00:00Z");
const ownerCtx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const open: Db[] = [];
afterEach(async () => {
  setAppMode("signed_out");
  setRealProvidersDb(null);
  for (const d of open.splice(0)) await d.close().catch(() => {});
});

/** A real database and an independent sample database (its own PGlite instance, marked sample). */
async function twoDbs() {
  const real = await openMemoryDb();
  open.push(real);
  const sample = await reopen(await snapshot(real));
  open.push(sample);
  markSampleDb(sample);
  markSampleDb(sample.raw);
  return { real, sample, ws: (await real.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id };
}

async function textHits(d: Db, needle: string): Promise<string[]> {
  const cols = await d.query<{ t: string; c: string }>(
    "select table_name as t, column_name as c from information_schema.columns where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb', 'json')",
  );
  const hits: string[] = [];
  for (const { t, c } of cols.rows) {
    const r = await d.query<{ n: number }>(`select count(*)::int as n from "${t}" where "${c}"::text ilike $1`, [`%${needle}%`]);
    if (r.rows[0].n > 0) hits.push(`${t}.${c}`);
  }
  return hits;
}

async function realCounts(real: Db): Promise<Record<string, number>> {
  const SKIP = ["audit_log", "audit_heads", "idempotency_keys", "app_meta"]; // the audit row and its bookkeeping
  const ts = (
    await real.query<{ t: string }>(
      "select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
    )
  ).rows;
  const out: Record<string, number> = {};
  for (const { t } of ts) if (!SKIP.includes(t)) out[t] = (await real.query<{ n: number }>(`select count(*)::int as n from "${t}"`)).rows[0].n;
  return out;
}

const auditCount = async (d: Db) => (await d.query<{ n: number }>("select count(*)::int as n from audit_log")).rows[0].n;

describe("BP-24 sample workspace (F-S1-03, D571)", () => {
  it("a signed-in founder enters the sample and comes back to the same session", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the signed-in session stays in memory and \"Back to my workspace\" restores it"
    const session = { email: "founder@lane.example.com", signedInAtMs: T0 };
    const m = createModeSwitch({ mode: "connected", session });
    m.enterSample();
    expect(m.mode()).toBe("sample");
    expect(getAppMode()).toBe("sample");
    expect(m.backToWorkspace()).toBe("connected");
    expect(getAppMode()).toBe("connected");
    expect(m.session()).toEqual(session);
  });

  it("the sample lives only in its own database: the real one never holds a sample row", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the demo company lives in its own separate sample database (BP-01b mode `sample`), never as flagged rows in the real one"
    const { real, sample } = await twoDbs();
    const s = await seedSampleCompany(sample);
    expect(s.ws).toBeTruthy();
    expect(await textHits(sample, SAMPLE_COMPANY.domain)).not.toEqual([]);
    expect(await textHits(real, SAMPLE_COMPANY.domain)).toEqual([]);
    expect(await textHits(real, SAMPLE_COMPANY.name)).toEqual([]);
    // every sample address is on a reserved test domain (DB-75)
    const emails = await sample.query<{ email: string }>("select email from people");
    expect(emails.rows.length).toBeGreaterThan(0);
    for (const { email } of emails.rows) expect(isReservedRecipient(email), email).toBe(true);
  });

  it("in sample mode the wrapper refuses approve and send; other actions still work", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Sample mode: approve and send are refused for any sample item"
    const { sample } = await twoDbs();
    const s = await seedSampleCompany(sample);
    setAppMode("sample");
    for (const name of ["approval.approve", "approval.bulk_confirm", "approve.sequence", "send.step", "send.reply", "outbox.enqueue", "bulk_approve.confirm", "reply.send", "sequence.approve", "draft.approve"]) {
      let ran = false;
      const r = await runAction(sample, ownerCtx(s.ws), { name, idempotencyId: `bp24-${name}`, run: async () => void (ran = true) });
      expect(r, name).toMatchObject({ ok: false, code: "sample_mode" });
      expect(ran, name).toBe(false);
    }
    const ok = await runAction(sample, ownerCtx(s.ws), { name: "guide.complete", idempotencyId: "bp24-guide", run: async () => 1 });
    expect(ok.ok).toBe(true);
    expect((await sample.query("select 1 from sends")).rows).toEqual([]);
  });

  it("the sample database refuses approve and send even when the mode flag says connected", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the action wrapper refuses approve and send whenever the mode is `sample`"
    const { real, sample, ws } = await twoDbs();
    const s = await seedSampleCompany(sample);
    setAppMode("connected");
    let ran = false;
    const r = await runAction(sample, ownerCtx(s.ws), { name: "approval.approve", idempotencyId: "bp24-db", run: async () => void (ran = true) });
    expect(r).toMatchObject({ ok: false, code: "sample_mode" });
    expect(ran).toBe(false);
    // the real database in connected mode is not affected by the rule
    const realOk = await runAction(real, ownerCtx(ws), { name: "approval.approve", idempotencyId: "bp24-real", run: async () => 1 });
    expect(realOk.ok).toBe(true);
    expect(isSampleDb(real)).toBe(false);
  });

  it("sample data never reaches a backup or the real providers (events, north star, lessons, keep store)", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the next backup, export, events, north-star counts and lessons contain no sample row"
    const { real, sample } = await twoDbs();
    await seedSampleCompany(sample);
    const deps = { store: {} as never, deviceId: "d", nowMs: () => T0, restoreAndCount: async () => ({}) };
    expect(() => new BackupManager({ ...deps, db: sample })).toThrow(SampleDataError);
    expect(() => new BackupManager({ ...deps, db: real })).not.toThrow();
    expect(() => setRealProvidersDb(sample)).toThrow(SampleDataError);
    expect(() => setRealProvidersDb(sample.raw)).toThrow(SampleDataError);
    expect(() => setRealProvidersDb(real)).not.toThrow();
    // what a backup of the real database would hold: no sample row
    const restored = await reopen(await snapshot(real));
    open.push(restored);
    expect(await textHits(restored, SAMPLE_COMPANY.domain)).toEqual([]);
  });

  it("Clear sample data deletes the sample and leaves the real database untouched, with one audit row there", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "\"Clear sample data\" deletes the sample database and leaves the real one untouched"
    const { real, sample } = await twoDbs();
    await seedSampleCompany(sample);
    const audits = await auditCount(real);
    const before = await realCounts(real);
    const modes = createModeSwitch({ mode: "connected", session: { email: "founder@lane.example.com", signedInAtMs: T0 } });
    modes.enterSample();
    let dropped = false;
    const r = await clearSampleData({ modes, dropSampleDb: async () => void (dropped = true), realDb: real, idempotencyId: "clear-1" });
    expect(dropped).toBe(true);
    expect(r.mode).toBe("connected");
    expect(modes.mode()).toBe("connected");
    expect(await realCounts(real)).toEqual(before);
    expect(await auditCount(real)).toBe(audits + 1);
    const last = await real.query<{ action: string }>("select action from audit_log order by seq desc limit 1");
    expect(last.rows[0].action).toBe("sample.clear");
  });

  it("a signed-out visitor who clears the sample goes back to sign-in, with no audit row", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "\"Clear sample data\" returns to sign-in, no audit row"
    const { real } = await twoDbs();
    const audits = await auditCount(real);
    const modes = createModeSwitch({ mode: "signed_out", session: null });
    modes.enterSample();
    let dropped = false;
    const r = await clearSampleData({ modes, dropSampleDb: async () => void (dropped = true), realDb: null });
    expect(dropped).toBe(true);
    expect(r.mode).toBe("signed_out");
    expect(await auditCount(real)).toBe(audits);
  });
});

describe("BP-24 privacy link (F-S1-12)", () => {
  it("the privacy policy defaults to the production site's /privacy", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Every email footer carries `legal_identity.privacy_url` (BP-07 footer; defaults to the production `/privacy`)."
    expect(DEFAULT_PRIVACY_PATH).toBe("/privacy");
    expect(defaultPrivacyUrl("https://gtm-dashboard.pages.dev")).toBe("https://gtm-dashboard.pages.dev/privacy");
    expect(defaultPrivacyUrl("https://gtm-dashboard.pages.dev/")).toBe("https://gtm-dashboard.pages.dev/privacy");
  });
});
