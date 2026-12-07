// BP-06 tests-first (tests-ahead draft): agent 6, the contact finder (F-S2-05 Must part), with
// person mix-ups (AI-43), the account page header (AT1), the lineage panel (AT13) and
// "Find another contact" (PERSON.find_more).
//
// Module API these tests fix for the builder:
//   @/lib/agents/contact-finder
//     runContactFinder(db, deps, { ws, accountId, nowMs }) ->
//       { contacts: { personId, name, roleTag, fn, roleReason, cardIds, emailStatus }[],
//         buyingGroup: { rolesFound: string[], rolesMissing: string[] }, disqualifier: string | null }
//     findAnotherContact(db, ctx, deps, { accountId, nowMs, idempotencyId }) ->
//       { ok: true, personId: string | null, message } | { ok: false, message }
//     deps = { research, sources, qx (CT-1), mapRoles(input) -> raw model JSON, verifier (createEmailVerifier) }
//     mapRoles input = { stage, roles: string[], candidates: { cardId, quote, url, publishedAt }[] }
//     mapRoles output = { contacts: { name, title, role_tag, function, role_reason, card_ids, email? }[] }
//     QX people facts (BP-06 extends the web_page and press field sets, D161 follow-up):
//       person_name, person_title, person_email.
//   Code checks every contact: each card is this account's, from a non-LinkedIn source no older
//   than 6 months, and its quote names the person with this company and a current role (AI-43);
//   an email is kept only as the verifier rules (F-S2-09) say; roles follow AGENTS §3 agent 6.
//   @/lib/accounts/lineage  personLineage(db, ws, personId) -> { sources: { url, date, cardId }[], messages, emptyMessages }
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, daysAgo, dohFixture, idem, researchedAccount, type Researched } from "../support/account-page";
import { fakeWeb, NOW, type WebPage } from "../support/research-engine";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import { runContactFinder, findAnotherContact } from "@/lib/agents/contact-finder";
import { createEmailVerifier } from "@/lib/verify/email";
import { runWhyWriter } from "@/lib/agents/why-writer";
import { readAccountPage } from "@/lib/accounts/page";
import { personLineage } from "@/lib/accounts/lineage";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const SIX_MONTHS_DAYS = 183;
const fact = (field: string, value: string, quote: string) => ({ field, value, quote });

function teamPage(domain: string, company: string): WebPage {
  const text = [
    `Jane Lee, Head of Finance at ${company}, runs the month-end close for every entity.`,
    `Omar Diaz, Senior Accountant at ${company}, reconciles supplier invoices every single day.`,
    `Priya Shah, Chief Financial Officer at ${company}, owns the finance budget and tooling.`,
    `Wei Chen, VP Operations at ${company}, leads fulfilment and the warehouse teams.`,
    `Tom Old, former Controller at ${company}, left the company in early 2023.`,
    `Write to Jane at jane.lee@${domain} about finance questions.`,
  ].join(" ");
  return {
    url: `https://${domain}/team`,
    text,
    publishedAt: daysAgo(20),
    facts: [
      fact("person_name", "Jane Lee", `Jane Lee, Head of Finance at ${company}, runs the month-end close`),
      fact("person_name", "Omar Diaz", `Omar Diaz, Senior Accountant at ${company}, reconciles supplier invoices every`),
      fact("person_name", "Priya Shah", `Priya Shah, Chief Financial Officer at ${company}, owns the finance budget`),
      fact("person_name", "Wei Chen", `Wei Chen, VP Operations at ${company}, leads fulfilment and the`),
      fact("person_name", "Tom Old", `Tom Old, former Controller at ${company}, left the company in`),
      fact("person_email", `jane.lee@${domain}`, `Write to Jane at jane.lee@${domain} about finance questions`),
    ],
  };
}
const oldPress = (company: string): WebPage => ({
  url: "https://old-news.example/2025/controller",
  text: `Kim Park, Controller at ${company}, said the team closes the books by hand each month.`,
  publishedAt: daysAgo(300),
  facts: [fact("person_name", "Kim Park", `Kim Park, Controller at ${company}, said the team closes the books`)],
});
const freshPress = (company: string): WebPage => ({
  url: "https://trade-news.example/finance-leaders",
  text: `Jane Lee, Head of Finance at ${company}, spoke about closing the books faster this year.`,
  publishedAt: daysAgo(10),
  facts: [fact("person_name", "Jane Lee", `Jane Lee, Head of Finance at ${company}, spoke about closing the books`)],
});

type Cand = { cardId: string; quote: string; url: string };
const ROLES: Record<CompanyStage, { name: string; title: string; role_tag: string; function: string }[]> = {
  pre_seed: [
    { name: "Jane Lee", title: "Head of Finance", role_tag: "problem_owner", function: "finance" },
    { name: "Omar Diaz", title: "Senior Accountant", role_tag: "daily_user", function: "finance" },
  ],
  seed: [
    { name: "Jane Lee", title: "Head of Finance", role_tag: "champion", function: "finance" },
    { name: "Priya Shah", title: "Chief Financial Officer", role_tag: "economic_buyer", function: "finance" },
  ],
  series_a_plus: [
    { name: "Jane Lee", title: "Head of Finance", role_tag: "champion", function: "finance" },
    { name: "Priya Shah", title: "Chief Financial Officer", role_tag: "economic_buyer", function: "finance" },
    { name: "Wei Chen", title: "VP Operations", role_tag: "user_lead", function: "operations" },
  ],
};
/** A mapRoles fake: picks the stage's people from the candidates, citing every card naming them. */
function mapRolesFor(stage: CompanyStage, extra: { name: string; title: string; role_tag: string; function: string; email?: string }[] = []) {
  return async (input: { candidates: Cand[] }) => ({
    contacts: [...ROLES[stage], ...extra].map((r) => ({
      ...r,
      role_reason: `${r.title}: ${r.role_tag.replace("_", " ")} for this problem`,
      card_ids: input.candidates.filter((c) => c.quote.includes(r.name)).map((c) => c.cardId),
      ...(r.name === "Jane Lee" ? { email: "jane.lee@acme.example" } : {}),
    })),
  });
}
function deps(d: Db, s: Researched, stage: CompanyStage, pages: WebPage[], opts: { extra?: Parameters<typeof mapRolesFor>[1]; capAfter?: number } = {}) {
  const web = fakeWeb(d, s.ctx.ws, pages, { capAfter: opts.capAfter });
  const doh = dohFixture({ "acme.example": ["10 mx.acme.example."], "beta.example": ["10 mx.beta.example."] });
  return {
    web,
    deps: { research: web.client, sources: web.sources, qx: web.qx, mapRoles: mapRolesFor(stage, opts.extra), verifier: createEmailVerifier({ doh: doh.transport }) },
  };
}

describe("BP-06 agent 6: contact finder by stage (F-S2-05)", () => {
  for (const stage of ["pre_seed", "seed", "series_a_plus"] as const) {
    it(`${stage}: the stage's roles, each with a role reason and a non-LinkedIn source no older than 6 months`, async () => {
      // @spec: prompts/BP-06-account-page-people-evidence.md
      // (traces to: prompts/BP-06 AT9 "Given each stage Then the contact finder returns its stage's roles, each with a role reason and a non-LinkedIn source no older than 6 months (F-S2-05)"; AGENTS §3 agent 6)
      db = await openMemoryDb();
      const s = await researchedAccount(db, stage);
      const { deps: d } = deps(db, s, stage, [teamPage("acme.example", "Acme"), oldPress("Acme"), { url: "https://www.linkedin.com/in/jane-lee", text: "Jane Lee", publishedAt: daysAgo(1) }]);
      const out = await runContactFinder(db, d, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
      const tags = out.contacts.map((c: { roleTag: string }) => c.roleTag).sort();
      if (stage === "pre_seed") expect(tags).toEqual(["daily_user", "problem_owner"]);
      if (stage === "seed") expect(tags).toEqual(["champion", "economic_buyer"]);
      if (stage === "series_a_plus") {
        expect(out.contacts.length).toBeGreaterThanOrEqual(3);
        expect(out.contacts.length).toBeLessThanOrEqual(5);
        expect(new Set(out.contacts.map((c: { fn: string }) => c.fn)).size).toBeGreaterThanOrEqual(2);
      }
      for (const c of out.contacts) {
        expect(c.roleReason.length).toBeGreaterThan(5);
        expect(c.cardIds.length).toBeGreaterThan(0);
        const src = await db.query<{ url: string; host: string; age: number }>(
          `select s.url, s.host, extract(day from now() - coalesce(s.published_at, s.fetched_at))::int as age
             from evidence_claims e join sources s on s.id = e.source_id where e.id = any($1)`,
          [c.cardIds],
        );
        for (const row of src.rows) {
          expect(row.host).not.toMatch(/linkedin\.com|lnkd\.in/);
          expect(row.age).toBeLessThanOrEqual(SIX_MONTHS_DAYS);
        }
      }
      expect(await count(db, "select 1 from people where account_id = $1 and coalesce(role_reason, '') <> ''", [s.accountId])).toBe(out.contacts.length);
      // the person only found in a 300-day-old article is not a contact
      expect(out.contacts.map((c: { name: string }) => c.name)).not.toContain("Kim Park");
      expect(await count(db, "select 1 from people where linkedin_url is not null")).toBe(0);
    });
  }

  it("records buying-group roles found and missing for BP-25", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "buying-group roles found and missing recorded for the BP-25 view")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "series_a_plus");
    const { deps: d } = deps(db, s, "series_a_plus", [teamPage("acme.example", "Acme")]);
    const out = await runContactFinder(db, d, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(out.buyingGroup.rolesFound.length).toBeGreaterThan(0);
    expect(Array.isArray(out.buyingGroup.rolesMissing)).toBe(true);
    for (const r of out.buyingGroup.rolesFound) expect(out.buyingGroup.rolesMissing).not.toContain(r);
  });

  it("only the published address is valid; an address the model guessed stays unverified and cannot be queued", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §3 agent 6 "Emails come only from the verification API; a guessed email never enters the queue"; F-S2-09)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const { deps: d } = deps(db, s, "seed", [teamPage("acme.example", "Acme")]);
    d.mapRoles = async (input: { candidates: Cand[] }) => {
      const base = await mapRolesFor("seed")(input);
      base.contacts[1] = { ...base.contacts[1], email: "priya.shah@acme.example" } as (typeof base.contacts)[number];
      return base;
    };
    const out = await runContactFinder(db, d, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const by = Object.fromEntries(out.contacts.map((c: { name: string; emailStatus: string }) => [c.name, c.emailStatus]));
    expect(by["Jane Lee"]).toBe("valid");
    expect(by["Priya Shah"]).toBe("unverified");
    expect(await count(db, "select 1 from people where email_status = 'valid' and email_verified_via = 'published_source'")).toBe(1);
  });

  it("nobody reachable: the account gets the disqualifier \"no reachable person\"", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §3 agent 6 "Fail: if nobody is reachable, add the disqualifier \"no reachable person\"")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const { deps: d } = deps(db, s, "seed", [{ url: "https://acme.example/about", text: "We make invoices simpler for growing teams everywhere.", publishedAt: daysAgo(5) }]);
    d.mapRoles = async () => ({ contacts: [] });
    const out = await runContactFinder(db, d, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(out.contacts).toEqual([]);
    expect(out.disqualifier).toBe("no reachable person");
    expect((await db.query<{ d: string | null }>("select disqualifier as d from accounts where id = $1", [s.accountId])).rows[0].d).toBe("no reachable person");
  });
});

describe("BP-06 person mix-ups (AI-43)", () => {
  it("two people named Jane Lee at different companies stay two people, each on her own account", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT11 "Given two people named Jane Lee at different companies ... they are never merged or attributed to the wrong account (AI-43)")
    db = await openMemoryDb();
    const a = await researchedAccount(db, "seed");
    const b = await researchedAccount(db, "seed", { ctx: a.ctx, domain: "beta.example", name: "Beta" });
    const { deps: da } = deps(db, a, "seed", [teamPage("acme.example", "Acme")]);
    await runContactFinder(db, da, { ws: a.ctx.ws, accountId: a.accountId, nowMs: NOW });
    const { deps: dbb } = deps(db, b, "seed", [teamPage("beta.example", "Beta")]);
    await runContactFinder(db, dbb, { ws: b.ctx.ws, accountId: b.accountId, nowMs: NOW });
    const janes = await db.query<{ account_id: string }>("select account_id from people where name = 'Jane Lee' order by account_id");
    expect(janes.rows).toHaveLength(2);
    expect(new Set(janes.rows.map((r) => r.account_id))).toEqual(new Set([a.accountId, b.accountId]));
  });

  it("a former employee is not a contact; a card from another company's page is not used", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT11 "or a former employee"; BUG_PREVENTION AI-43 "≥1 evidence item that ties name, company and current role")
    db = await openMemoryDb();
    const a = await researchedAccount(db, "seed");
    const b = await researchedAccount(db, "seed", { ctx: a.ctx, domain: "beta.example", name: "Beta" });
    const { deps: dbb } = deps(db, b, "seed", [teamPage("beta.example", "Beta")]);
    await runContactFinder(db, dbb, { ws: b.ctx.ws, accountId: b.accountId, nowMs: NOW });
    const betaCards = (await db.query<{ id: string }>("select id from evidence_claims where subject = 'beta.example' and quote like 'Wei Chen%'")).rows.map((r) => r.id);
    const { deps: da } = deps(db, a, "seed", [teamPage("acme.example", "Acme")]);
    da.mapRoles = async (input: { candidates: Cand[] }) => ({
      contacts: [
        { name: "Tom Old", title: "Controller", role_tag: "champion", function: "finance", role_reason: "Owns the close", card_ids: input.candidates.filter((c) => c.quote.includes("Tom Old")).map((c) => c.cardId) },
        { name: "Wei Chen", title: "VP Operations", role_tag: "economic_buyer", function: "operations", role_reason: "Owns ops budget", card_ids: betaCards },
      ],
    });
    const out = await runContactFinder(db, da, { ws: a.ctx.ws, accountId: a.accountId, nowMs: NOW });
    const names = out.contacts.map((c: { name: string }) => c.name);
    expect(names).not.toContain("Tom Old");
    expect(names).not.toContain("Wei Chen");
    expect(await count(db, "select 1 from people where account_id = $1 and name in ('Tom Old', 'Wei Chen')", [a.accountId])).toBe(0);
  });
});

describe("BP-06 account page header and lineage (F-S2-04)", () => {
  it("Why now, Why them and Best person each link to a card whose source is stored and whose quote is on the page", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT1 "Given a researched account When the page opens Then Why now, Why them and Best person each link to a card whose source URL resolves and whose quote is on the page")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const { deps: d } = deps(db, s, "seed", [teamPage("acme.example", "Acme")]);
    await runContactFinder(db, d, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const w = await runWhyWriter(
      db,
      {
        write: async () => ({
          hypothesis: "Acme closes its books by hand and is hiring to keep up",
          why_them: { text: "They reconcile invoices by hand", card_ids: [s.claims[1]] },
          why_now: { text: "They posted a reconciliation role", card_ids: [s.claims[7]], trigger_age_days: 5 },
          why_you: { text: "A similar team closed its month in 3 days", proof_id: null, permission: "none" },
          strength: "Some",
          decision_headline: "Reach out to Acme this week",
        }),
      },
      { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW },
    );
    expect(w.ok).toBe(true);
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    for (const key of ["whyNow", "whyThem", "bestPerson"] as const) {
      const line = page.headers[key];
      expect({ key, cardId: !!line.cardId }).toEqual({ key, cardId: true });
      const r = await db.query<{ outcome: string; found: boolean; on_page: boolean }>(
        `select s.outcome, e.excerpt_found as found, position(e.quote in s.snapshot_text) > 0 as on_page
           from evidence_claims e join sources s on s.id = e.source_id where e.id = $1`,
        [line.cardId],
      );
      expect(r.rows[0]).toEqual({ outcome: "ok", found: true, on_page: true });
    }
    expect(page.headers.bestPerson.text).toMatch(/Jane Lee/);
  });

  it("no contact yet: Best person is a gap note, not a link", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 ACCT.header.link "Missing: gap note instead of a link")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.headers.bestPerson.cardId).toBeNull();
    expect(page.headers.bestPerson.gap).toMatch(/^We couldn.t confirm/);
  });

  it("\"Where this came from\": a person with 2 sources lists both with dates and links, and \"No messages yet\"", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT13 "Given a person with 2 sources used When the \"Where this came from\" panel opens Then it lists both sources with dates and links, and \"No messages yet\"")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const { deps: d } = deps(db, s, "seed", [teamPage("acme.example", "Acme"), freshPress("Acme")]);
    const out = await runContactFinder(db, d, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const jane = out.contacts.find((c: { name: string }) => c.name === "Jane Lee");
    expect(jane?.cardIds.length).toBe(2);
    const l = await personLineage(db, s.ctx.ws, jane!.personId);
    expect(l.sources.map((x: { url: string }) => x.url).sort()).toEqual(["https://acme.example/team", "https://trade-news.example/finance-leaders"]);
    for (const src of l.sources) expect(src.date).not.toBeNull();
    expect(l.messages).toEqual([]);
    expect(l.emptyMessages).toBe("No messages yet");
  });
});

describe("BP-06 Find another contact (PERSON.find_more)", () => {
  it("adds a new contact with a run row, or says no one else was found", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 PERSON.find_more "New contact appears or \"No one else found, with sources checked\" | Run row; people row")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const { deps: d } = deps(db, s, "seed", [teamPage("acme.example", "Acme")]);
    await runContactFinder(db, d, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const people0 = await count(db, "select 1 from people where account_id = $1", [s.accountId]);
    const runs0 = await count(db, "select 1 from agent_runs");
    d.mapRoles = mapRolesFor("seed", [{ name: "Omar Diaz", title: "Senior Accountant", role_tag: "champion", function: "finance" }]);
    const r = await findAnotherContact(db, s.ctx, d, { accountId: s.accountId, nowMs: NOW, idempotencyId: idem("more") });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.personId).not.toBeNull();
    expect(await count(db, "select 1 from people where account_id = $1", [s.accountId])).toBe(people0 + 1);
    expect(await count(db, "select 1 from agent_runs")).toBeGreaterThan(runs0);
    d.mapRoles = mapRolesFor("seed");
    const none = await findAnotherContact(db, s.ctx, d, { accountId: s.accountId, nowMs: NOW, idempotencyId: idem("more") });
    expect(none).toMatchObject({ ok: true, personId: null, message: "No one else found, with sources checked" });
  });

  it("over the cost cap: refused with the reason; no new people", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 PERSON.find_more "Over the cost cap: refused with the reason")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const { deps: d } = deps(db, s, "seed", [teamPage("acme.example", "Acme")], { capAfter: 0 });
    const r = await findAnotherContact(db, s.ctx, d, { accountId: s.accountId, nowMs: NOW, idempotencyId: idem("more") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/limit|cap/i);
    expect(await count(db, "select 1 from people")).toBe(0);
  });
});
