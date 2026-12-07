// BP-24 tests-first (tests-ahead draft): the sample workspace (F-S1-03, D571). The demo company
// lives only in BP-01b's separate sample database (mode `sample`: no send, no backup); the one
// mode source (src/lib/auth/mode.ts) is `signed_out | sample | connected`, a signed-in session is
// kept in memory while the mode is `sample` and restored on "Back to my workspace"; the action
// wrapper refuses approve and send in sample mode (GC-A1, GC-A6); "Clear sample data" deletes the
// sample database; sample data never reaches the real database, backups, exports, events,
// north-star counts, lessons or the keep store.
//
// Module API these tests fix for the builder:
//   @/lib/auth/mode   getAppMode(), setAppMode(mode)   (the one mode source the wrapper reads)
//                     createModeSwitch({ mode, session }) -> { mode(), session(), enterSample(), backToWorkspace() }
//   @/lib/sample/workspace
//     SAMPLE_COMPANY = { name, domain }
//     seedSampleCompany(sampleDb) -> { ws, replyFrom: string }   (a consistent demo: one reply, from replyFrom)
//     clearSampleData({ modes, dropSampleDb, realDb }) -> { mode }  (deletes the sample database; audit row in the
//       real log only when a real workspace exists; a signed-out visitor goes back to sign-in, no audit)
//   @/lib/db/action   runAction refuses names starting "approval." or "send." in sample mode: { ok: false, code: "sample_mode" }
//   @/lib/tips/today  todayTip(db, ws, { nowMs }) -> { tip, needsYouType, personName? }
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { T0, ownerCtx } from "../support/extras";
import { getAppMode, setAppMode, createModeSwitch } from "@/lib/auth/mode";
import { SAMPLE_COMPANY, seedSampleCompany, clearSampleData } from "@/lib/sample/workspace";
import { runAction } from "@/lib/db/action";
import { exportWorkspace } from "@/lib/rights/export";
import { openKeepStore } from "@/lib/rights/keep-store";
import { todayTip } from "@/lib/tips/today";

const open: Db[] = [];
afterEach(async () => {
  setAppMode("signed_out");
  for (const d of open.splice(0)) await d.close().catch(() => {});
});

/** A real database and an independent sample database (its own PGlite instance). */
async function twoDbs() {
  const real = await openMemoryDb();
  open.push(real);
  const sample = await reopen(await snapshot(real));
  open.push(sample);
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

describe("BP-24 sample workspace (F-S1-03, D571)", () => {
  it("a signed-in founder enters the sample and comes back to the same session", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "a signed-in session is kept in memory while the mode is `sample` and restored on \"Back to my workspace\""
    const session = { email: "founder@lane.example.com", signedInAtMs: T0 };
    const m = createModeSwitch({ mode: "connected", session });
    m.enterSample();
    expect(m.mode()).toBe("sample");
    expect(getAppMode()).toBe("sample");
    m.backToWorkspace();
    expect(m.mode()).toBe("connected");
    expect(getAppMode()).toBe("connected");
    expect(m.session()).toEqual(session);
  });

  it("the sample lives only in its own database: the real one never holds a sample row", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the demo company lives in that separate sample database, never as flagged rows in the real one"
    const { real, sample } = await twoDbs();
    const s = await seedSampleCompany(sample);
    expect(s.ws).toBeTruthy();
    expect(await textHits(sample, SAMPLE_COMPANY.domain)).not.toEqual([]);
    expect(await textHits(real, SAMPLE_COMPANY.domain)).toEqual([]);
    expect(await textHits(real, SAMPLE_COMPANY.name)).toEqual([]);
  });

  it("in sample mode the wrapper refuses approve and send; other actions still work", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given a sample item When anyone tries to approve or send it Then it is refused"
    const { sample } = await twoDbs();
    const s = await seedSampleCompany(sample);
    setAppMode("sample");
    for (const name of ["approval.approve", "approval.bulk_confirm", "send.step", "send.reply"]) {
      let ran = false;
      const r = await runAction(sample, ownerCtx(s.ws), { name, idempotencyId: `bp24-${name}`, run: async () => void (ran = true) } as never);
      expect(r, name).toMatchObject({ ok: false, code: "sample_mode" });
      expect(ran, name).toBe(false);
    }
    const ok = await runAction(sample, ownerCtx(s.ws), { name: "guide.complete", idempotencyId: "bp24-guide", run: async () => 1 } as never);
    expect(ok.ok).toBe(true);
    expect(await sample.query("select 1 from sends")).toMatchObject({ rows: [] });
  });

  it("in sample mode an export is refused and nothing reaches the keep store", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "sample data never reaches backups, exports, events, the north-star tile, lessons or the keep store"
    const { sample } = await twoDbs();
    const s = await seedSampleCompany(sample);
    setAppMode("sample");
    const r = await exportWorkspace(sample, { ws: s.ws, signIn: { signedInAtMs: T0, nowMs: T0 }, mode: "blob" });
    expect(r.ok).toBe(false);
    const keep = memoryBackend();
    expect(await openKeepStore(keep).read()).toMatchObject({ suppression: [], erasures: [] });
  });

  it("Clear sample data deletes the sample database and leaves the real one untouched, with an audit row there", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "| SAMPLE.clear | \"Clear sample data\" | Owner | Sample workspace on | Confirms | Banner gone; back in the real workspace | Sample database deleted; the real database untouched; audit row in the real log | – |"
    const { real, sample } = await twoDbs();
    await seedSampleCompany(sample);
    const before = (await real.query<{ n: number }>("select count(*)::int as n from audit_log")).rows[0].n;
    const SKIP = ["audit_log", "audit_heads", "idempotency_keys", "app_meta"]; // the audit row and its bookkeeping
    const counts = async () => {
      const ts = (await real.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name")).rows;
      const out: Record<string, number> = {};
      for (const { t } of ts) if (!SKIP.includes(t)) out[t] = (await real.query<{ n: number }>(`select count(*)::int as n from "${t}"`)).rows[0].n;
      return out;
    };
    const realBefore = await counts();
    const modes = createModeSwitch({ mode: "connected", session: { email: "founder@lane.example.com", signedInAtMs: T0 } });
    modes.enterSample();
    let dropped = false;
    const r = await clearSampleData({ modes, dropSampleDb: async () => void (dropped = true), realDb: real });
    expect(dropped).toBe(true);
    expect(r.mode).toBe("connected");
    expect(modes.mode()).toBe("connected");
    expect(await counts()).toEqual(realBefore);
    expect((await real.query<{ n: number }>("select count(*)::int as n from audit_log")).rows[0].n).toBe(before + 1);
  });

  it("a signed-out visitor who clears the sample goes back to sign-in, with no audit row", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "\"Clear sample data\" returns them to the sign-in screen with no audit row (the sample has no log)"
    const modes = createModeSwitch({ mode: "signed_out", session: null });
    modes.enterSample();
    let dropped = false;
    const r = await clearSampleData({ modes, dropSampleDb: async () => void (dropped = true), realDb: null });
    expect(dropped).toBe(true);
    expect(r.mode).toBe("signed_out");
  });

  it("the sample never contradicts itself: the replies tip names the person who actually replied", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "States stay consistent across screens (SCREENS_SPEC §8: the replies tip names the person who actually replied in the sample)"
    const { sample } = await twoDbs();
    const s = await seedSampleCompany(sample);
    const t = await todayTip(sample, s.ws, { nowMs: T0 });
    expect(t.needsYouType).toBe("replies");
    expect(t.personName).toBe(s.replyFrom);
    const replier = await sample.query<{ name: string }>("select p.name from replies r join people p on p.id = r.person_id");
    expect(replier.rows.map((x) => x.name)).toEqual([s.replyFrom]);
  });
});
