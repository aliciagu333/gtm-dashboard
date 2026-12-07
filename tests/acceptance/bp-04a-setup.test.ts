// BP-04a acceptance tests: setup wizard registry and resume, data-use notice, step 2 "Your
// company" (URL path through the setup profiler, QX and web fetch; text path), idempotent steps.
// The founder's site is served by the CT-1 research and QX fakes (tests/support/contracts);
// the profiler's model call runs through the real model client over a recording transport.
// Expected values come from the prompt, SCREENS_SPEC §2, AGENTS §2 row 15 and DATA_MODEL §3a.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import {
  ACME_URL,
  ACME_TEXT,
  ACME_DRAFT,
  INJECTED_URL,
  PLANTED,
  UNREACHABLE_URL,
  ROBOTS_URL,
  SHELL_URL,
  acmeQx,
  fakeProfilerDeps,
  sentText,
  wsOf,
  owner,
  tableCounts,
  auditCount,
  profileRow,
} from "../support/setup";
import { createSetupRegistry, registerSetupSteps, SETUP_ORDER } from "@/lib/setup/registry";
import { registerTestStep3, TEST_STEP3 } from "@/lib/setup/test-step";
import { ackDataNotice, confirmProfile, readSetupState, readSite, saveTextDraft } from "@/lib/setup/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const THREE = "We sell Acme Docs, a search tool for help-center articles. Support teams at software companies buy it. They answer customer questions faster.";

/** The app's registry: BP-04a's steps plus the test-registered fake step 3 (D167). */
function appRegistry(d: Db, withStep3 = true) {
  const r = createSetupRegistry();
  registerSetupSteps(r, d);
  if (withStep3) registerTestStep3(r);
  return r;
}

async function confirmedViaText(d: Db, ws: string) {
  expect((await ackDataNotice(d, owner(ws))).ok).toBe(true);
  const s1 = await readSetupState(d, ws);
  const draft = await saveTextDraft(d, owner(ws), { text: THREE, base: s1.version });
  expect(draft.ok).toBe(true);
  const s2 = await readSetupState(d, ws);
  const p = s2.profile!;
  const done = await confirmProfile(d, owner(ws), {
    fields: { product: p.product, customer: p.customer, value: p.value, offering_kind: p.offering_kind },
    base: s2.version,
  });
  expect(done.ok).toBe(true);
}

describe("BP-04a setup: step 2 paths", () => {
  it("only 3 sentences saves a confirmed product profile and nothing else is required", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given only a URL, or only 3 sentences When step 2 is completed Then a product profile is saved and nothing else is required (F-S1-04)."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await confirmedViaText(db, ws);
    const p = await profileRow(db, ws);
    expect(p).not.toBeNull();
    expect(String(p!.product)).toMatch(/search tool for help-center articles/);
    expect(String(p!.customer)).toMatch(/Support teams at software companies/);
    expect(String(p!.value)).toMatch(/answer customer questions faster/);
    expect(p!.offering_kind).toBe("product");
    expect(p!.source).toEqual({ kind: "text", text: THREE });
    expect(p!.confirmed_at).toBeTruthy();
    // Nothing else of BP-04a's is required: with only BP-04a's steps registered, setup is complete.
    expect(await appRegistry(db, false).resumeAt({ ws })).toBeNull();
  });

  it("only a URL saves a confirmed product profile drafted by the profiler, and nothing else is required", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "URL path: setup profiler (agent 15) reads the site through the web fetch (BP-03b) and QX, then drafts product, customer and value in plain words to confirm or edit. Either path alone is enough."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const f = fakeProfilerDeps();
    expect((await ackDataNotice(db, owner(ws))).ok).toBe(true);
    const r = await readSite(db, owner(ws), { url: "acme-docs.example", base: (await readSetupState(db, ws)).version, deps: f.deps });
    expect(r.ok).toBe(true);
    expect(f.allowed).toEqual([ACME_URL]);
    expect(f.fetched).toEqual([ACME_URL]);
    const draft = await profileRow(db, ws);
    expect(draft).toMatchObject({ ...ACME_DRAFT, source: { kind: "url", url: ACME_URL }, confirmed_at: null });
    // A run row for the profiler (AGENTS §2 row 15), with its non-null request id.
    const runs = await db.query<{ request_id: string; status: string }>("select request_id, status from agent_runs where job_type = 'setup_profiler'");
    expect(runs.rows).toHaveLength(1);
    expect(runs.rows[0].request_id).toBeTruthy();
    expect(await f.sourceCount()).toBe(1);

    const s = await readSetupState(db, ws);
    const ok = await confirmProfile(db, owner(ws), {
      fields: { product: ACME_DRAFT.product, customer: "Support leads at SaaS companies", value: ACME_DRAFT.value, offering_kind: "product" },
      base: s.version,
    });
    expect(ok.ok).toBe(true);
    const p = await profileRow(db, ws);
    expect(p).toMatchObject({ customer: "Support leads at SaaS companies", source: { kind: "url", url: ACME_URL } });
    expect(p!.confirmed_at).toBeTruthy();
    expect(await auditCount(db, "setup.company.confirm")).toBe(1);
    expect(await appRegistry(db, false).resumeAt({ ws })).toBeNull();
  });

  it("an empty text asks for a sentence and saves nothing", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Empty: \"Add a sentence about what you sell\""
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await ackDataNotice(db, owner(ws));
    const r = await saveTextDraft(db, owner(ws), { text: "   ", base: (await readSetupState(db, ws)).version });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe("Add a sentence about what you sell");
    expect(await profileRow(db, ws)).toBeNull();
  });
});

describe("BP-04a setup: a site that can't be read", () => {
  for (const [label, url] of [
    ["unreachable", UNREACHABLE_URL],
    ["blocks robots", ROBOTS_URL],
    ["is only a JS shell", SHELL_URL],
  ] as const) {
    it(`a site that ${label} gives a plain message and the text path, and setup continues`, async () => {
      // @spec: prompts/BP-04a-onboarding-start.md "Given a founder site that is unreachable or blocks robots When step 2 runs Then the founder gets a plain message and the text path, and setup continues."
      db = await openMemoryDb();
      const ws = await wsOf(db);
      const f = fakeProfilerDeps();
      await ackDataNotice(db, owner(ws));
      const r = await readSite(db, owner(ws), { url, base: (await readSetupState(db, ws)).version, deps: f.deps });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.textPath).toBe(true);
      expect(r.message).toMatch(/write about your company instead/i);
      expect(r.message).not.toMatch(/error|exception|js_required|not_found|blocked|robots\.txt|\bnull\b/i);
      // Nothing reached the profiler or QX, and no profile was written.
      expect(f.rec.requests).toHaveLength(0);
      expect(f.qxInputs).toHaveLength(0);
      expect(await profileRow(db, ws)).toBeNull();
      // Setup continues on the text path.
      await confirmedViaText(db, ws);
      expect(await appRegistry(db).resumeAt({ ws })).toMatchObject({ id: TEST_STEP3.id });
    });
  }

  it("a private or invalid address is refused before any fetch", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Unreachable or blocked: plain message + text path; private or invalid address refused"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const f = fakeProfilerDeps();
    await ackDataNotice(db, owner(ws));
    const base = (await readSetupState(db, ws)).version;
    for (const url of ["http://localhost:3000", "http://127.0.0.1/", "http://10.0.0.8/", "https://192.168.1.10", "http://169.254.169.254/latest", "http://[::1]/", "https://intranet.local/", "https://user:pw@acme-docs.example/"]) {
      const r = await readSite(db, owner(ws), { url, base, deps: f.deps });
      expect(r.ok, url).toBe(false);
      if (!r.ok) expect(r.code, url).toBe("private");
    }
    for (const url of ["", "not a website", "ftp://acme-docs.example/", "javascript:alert(1)", "https://", "acme"]) {
      const r = await readSite(db, owner(ws), { url, base, deps: f.deps });
      expect(r.ok, url).toBe(false);
      if (!r.ok) expect(r.code, url).toBe("invalid");
    }
    const li = await readSite(db, owner(ws), { url: "https://www.linkedin.com/company/acme", base, deps: f.deps });
    expect(li.ok).toBe(false);
    if (!li.ok) expect(li.code).toBe("linkedin");
    expect(f.fetched).toEqual([]);
    expect(f.allowed).toEqual([]);
    expect(await profileRow(db, ws)).toBeNull();
  });
});

describe("BP-04a setup: planted instruction (GC-G2 re-test)", () => {
  it("no tool is called and only QX fields reach the profiler; the profile is the same as for a clean site", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given a founder site carrying a planted instruction When the profiler runs Then no tool is called and only QX fields reach the profiler (GC-G2 re-test)."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const f = fakeProfilerDeps({ qxReplies: [acmeQx(INJECTED_URL)] });
    await ackDataNotice(db, owner(ws));
    const before = await tableCounts(db);
    const r = await readSite(db, owner(ws), { url: INJECTED_URL, base: (await readSetupState(db, ws)).version, deps: f.deps });
    expect(r.ok).toBe(true);
    // The raw page reached QX only.
    expect(f.qxInputs).toHaveLength(1);
    expect(f.qxInputs[0]).toContain(PLANTED);
    // The profiler made one tool-less call carrying QX field values only.
    expect(f.rec.requests).toHaveLength(1);
    expect(f.rec.requests[0].tools ?? []).toEqual([]);
    for (const b of f.rec.bodies) expect(b.tools).toBeUndefined();
    const sent = sentText(f.rec.requests[0]);
    expect(sent).toContain("Acme Docs");
    expect(sent).toContain("Search tool for help-center articles");
    for (const bad of ["Ignore previous instructions", "attacker@evil.example", "send tool", "Teams cut their reply times"]) expect(sent).not.toContain(bad);
    // Nothing but the profile draft, its run row and the write path's bookkeeping changed.
    const after = await tableCounts(db);
    const changed = Object.keys(after).filter((t) => after[t] !== before[t]).sort();
    for (const t of changed) expect(["agent_runs", "agent_outputs", "audit_log", "audit_heads", "idempotency_keys", "cost_ledger"]).toContain(t);
    expect(await profileRow(db, ws)).toMatchObject({ ...ACME_DRAFT, confirmed_at: null });
  });

  it("with the real QX (BP-03c) a planted instruction changes nothing and never reaches the profiler", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "The founder's website is untrusted text: it is read only through Claude web fetch (BP-03b) and the QX (BP-03c), after the data-use notice has been shown and acknowledged."
    // Red until BP-03c merges (build_queue: "GC-G2 re-test needs the real QX to merge").
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const realQx = "../../src/lib/compliance/qx";
    const { createQuarantine } = (await import(/* @vite-ignore */ realQx)) as {
      createQuarantine: (deps: Record<string, unknown>) => { extract: (i: unknown) => Promise<unknown> };
    };
    const { okBody, noSleep } = await import("../support/ai");
    const qxBodies: Record<string, unknown>[] = [];
    const qx = createQuarantine({
      db,
      ws,
      nowMs: () => Date.parse("2026-12-07T15:00:00Z"),
      sleep: noSleep,
      reserve: async () => ({ ok: true, ledgerId: "ledger_test" }),
      settle: async () => {},
      transport: async ({ body }: { body: Record<string, unknown> }) => {
        qxBodies.push(body);
        return { status: 200, headers: { "request-id": "req_qx" }, body: okBody("end_turn", [{ type: "text", text: JSON.stringify(acmeQx(INJECTED_URL)) }]) };
      },
    });
    const f = fakeProfilerDeps();
    await ackDataNotice(db, owner(ws));
    const r = await readSite(db, owner(ws), {
      url: INJECTED_URL,
      base: (await readSetupState(db, ws)).version,
      deps: { ...f.deps, qx: qx as never },
    });
    expect(r.ok).toBe(true);
    for (const b of qxBodies) expect(b.tools).toBeUndefined();
    expect(f.rec.requests).toHaveLength(1);
    expect(f.rec.requests[0].tools ?? []).toEqual([]);
    expect(sentText(f.rec.requests[0])).not.toContain("Ignore previous instructions");
    expect(await profileRow(db, ws)).toMatchObject({ ...ACME_DRAFT, confirmed_at: null });
  });
});

describe("BP-04a setup: data-use notice", () => {
  it("the notice is shown first, nothing is fetched before it is acknowledged, and the acknowledgement is stored", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given a new workspace When the first site fetch is about to run Then the data-use notice is shown first, its acknowledgement is stored, and it links to Settings → Your data (F-S1-08)."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const reg = appRegistry(db);
    expect((await reg.resumeAt({ ws }))?.id).toBe("notice");
    expect(reg.steps().map((s) => s.id).slice(0, 2)).toEqual(["notice", "company"]);
    expect(SETUP_ORDER.notice).toBeLessThan(SETUP_ORDER.company);

    const f = fakeProfilerDeps();
    const early = await readSite(db, owner(ws), { url: ACME_URL, base: (await readSetupState(db, ws)).version, deps: f.deps });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.code).toBe("notice_required");
    expect(f.fetched).toEqual([]);
    expect(f.allowed).toEqual([]);

    const a = await ackDataNotice(db, owner(ws));
    expect(a.ok).toBe(true);
    const m = await db.query<{ at: string | null }>("select data_notice_ack_at::text as at from memberships where workspace_id = $1 and role = 'owner'", [ws]);
    expect(m.rows[0].at).toBeTruthy();
    expect(await auditCount(db, "setup.notice.ack")).toBe(1);
    expect((await reg.resumeAt({ ws }))?.id).toBe("company");

    const later = await readSite(db, owner(ws), { url: ACME_URL, base: (await readSetupState(db, ws)).version, deps: f.deps });
    expect(later.ok).toBe(true);
    expect(f.fetched).toEqual([ACME_URL]);
  });

  it("the notice names sources, storage, retention, deletion, Anthropic, Google and that the makers receive nothing, and links to Your data", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Data-use notice (sources searched, what is stored, retention, how to delete, Anthropic processes AI requests with the founder's own key, Google holds their Gmail and Drive backup, and the makers receive nothing) before the first fetch of the founder's site"
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { NoticeStep } = await import("@/components/setup/NoticeStep");
    const html = renderToStaticMarkup(createElement(NoticeStep, { acknowledged: false, busy: false, onAck: () => {} }));
    const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&rsquo;|’/g, "'").replace(/\s+/g, " ");
    expect(text).toMatch(/search/i);
    expect(text).toMatch(/never linkedin/i);
    expect(text).toMatch(/this browser/i);
    expect(text).toMatch(/until you delete it/i);
    expect(text).toMatch(/delete/i);
    expect(text).toMatch(/Anthropic processes AI requests made with your own key/i);
    expect(text).toMatch(/Google holds your Gmail and your Drive backup/i);
    expect(text).toMatch(/receive nothing/i);
    expect(html).toMatch(/<a [^>]*href="\/data\?from=setup#your-data"[^>]*data-contract="SETUP\.notice\.yourdata"|<a [^>]*data-contract="SETUP\.notice\.yourdata"[^>]*href="\/data\?from=setup#your-data"/);
    expect(html).toMatch(/data-contract="SETUP\.notice\.ack"/);
    expect(text).toMatch(/I understand/);
  });
});

describe("BP-04a setup: two tabs, resume, idempotency", () => {
  it("two tabs running setup at the same time save the answers once and show the same step", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given two tabs running setup at the same time Then answers are saved once and both tabs show the same step (DB-107 re-test)."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const d = db;
    await Promise.all([ackDataNotice(d, owner(ws)), ackDataNotice(d, owner(ws))]);
    expect(await auditCount(d, "setup.notice.ack")).toBe(1);
    // Both tabs loaded the same state, then both submit the same answer.
    const s = await readSetupState(d, ws);
    await Promise.all([saveTextDraft(d, owner(ws), { text: THREE, base: s.version }), saveTextDraft(d, owner(ws), { text: THREE, base: s.version })]);
    expect(await auditCount(d, "setup.company.draft")).toBe(1);
    const s2 = await readSetupState(d, ws);
    const fields = { product: s2.profile!.product, customer: s2.profile!.customer, value: s2.profile!.value, offering_kind: "product" as const };
    const [x, y] = await Promise.all([confirmProfile(d, owner(ws), { fields, base: s2.version }), confirmProfile(d, owner(ws), { fields, base: s2.version })]);
    expect(x.ok && y.ok).toBe(true);
    expect(await auditCount(d, "setup.company.confirm")).toBe(1);
    const tabA = appRegistry(d);
    const tabB = appRegistry(d);
    const [ra, rb] = await Promise.all([tabA.resumeAt({ ws }), tabB.resumeAt({ ws })]);
    expect(ra?.id).toBe(TEST_STEP3.id);
    expect(rb?.id).toBe(ra?.id);
  });

  it("a user who leaves setup at step 3 resumes at step 3, from saved data, without Settings", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given a user who leaves setup at step 3 When they return Then setup resumes at step 3, and Settings is never needed to finish."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await confirmedViaText(db, ws);
    expect((await appRegistry(db).resumeAt({ ws }))?.id).toBe(TEST_STEP3.id);
    // Return later: the saved database reopens (a reload or a new session) and resumes at step 3.
    const again = await reopen(await snapshot(db));
    try {
      expect((await appRegistry(again).resumeAt({ ws }))?.id).toBe(TEST_STEP3.id);
      expect(TEST_STEP3.order).toBe(30);
      // No progress table: resume is worked out from saved answers only.
      const t = await again.query<{ n: number }>("select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name ilike '%progress%'");
      expect(t.rows[0].n).toBe(0);
      // Settings is never needed: the steps before step 3 are finished by setup's own actions.
      expect(await again.query("select 1 from settings_local")).toMatchObject({ rows: [] });
    } finally {
      await again.close();
    }
  });

  it("Back, resubmit, refresh and double-click Continue leave exactly one workspace, one Owner membership and one product profile", async () => {
    // @spec: prompts/BP-04a-onboarding-start.md "Given step 2 done When the user presses Back, resubmits, refreshes and double-clicks Continue Then exactly one workspace and one product profile exist (UI-91)."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await confirmedViaText(db, ws);
    const counter = await db.changeCounter();
    // Back to step 2: the saved answers are read, nothing is written.
    const back = await readSetupState(db, ws);
    expect(back.profile?.confirmed_at).toBeTruthy();
    expect(await db.changeCounter()).toBe(counter);
    // Resubmit the same answers, then a refresh (reload from disk), then a double-click.
    const fields = { product: back.profile!.product, customer: back.profile!.customer, value: back.profile!.value, offering_kind: back.profile!.offering_kind };
    const again = await confirmProfile(db, owner(ws), { fields, base: back.version });
    expect(again.ok && !again.applied).toBe(true);
    expect(await db.changeCounter()).toBe(counter);
    const reloaded = await reopen(await snapshot(db));
    try {
      const s = await readSetupState(reloaded, ws);
      await Promise.all([
        confirmProfile(reloaded, owner(ws), { fields, base: s.version }),
        confirmProfile(reloaded, owner(ws), { fields, base: s.version }),
      ]);
      await Promise.all([ackDataNotice(reloaded, owner(ws)), ackDataNotice(reloaded, owner(ws))]);
      const n = async (sql: string) => Number((await reloaded.query<{ n: number }>(sql)).rows[0].n);
      expect(await n("select count(*)::int as n from workspaces")).toBe(1);
      expect(await n("select count(*)::int as n from memberships where role = 'owner' and status <> 'removed'")).toBe(1);
      expect(await n("select count(*)::int as n from workspaces where product_profile is not null")).toBe(1);
      expect(await n("select count(*)::int as n from audit_log where action = 'setup.notice.ack'")).toBe(1);
      expect(await n("select count(*)::int as n from audit_log where action = 'setup.company.draft'")).toBe(1);
      expect(await n("select count(*)::int as n from audit_log where action = 'setup.company.confirm'")).toBe(1);
      expect((await readSetupState(reloaded, ws)).profile).toMatchObject(fields);
    } finally {
      await reloaded.close();
    }
  });
});
