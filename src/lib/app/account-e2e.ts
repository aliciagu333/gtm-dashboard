/**
 * Account page e2e fixtures (client-only, BP-06). Runs only when Playwright set
 * window.__GTM_E2E__ (never in normal use), after the stage seed.
 *  - account "researched": Acme (acme.example) with criteria 1–8 met on fresh cards, 9 not met
 *    with a card, 10 unknown; criterion 3's source re-checked as gone (so 3 is unknown, D159);
 *    a hypothesis (Why them #1, Why now #7); Jane Lee (Head of Finance, champion, email valid
 *    from the team page, 2 sources) and Priya Shah (CFO, economic buyer, email unverified but
 *    published on the contact page, region unknown, 1 source).
 *  - "no_contacts": the same account with no people and no hypothesis.
 *  - "xss": "researched" with SEC-10 payloads in the company name, a quote and a person name.
 * The account and people go in through the real actions (upsertAccount, addPerson); the
 * research state (sources, cards, checks, hypothesis) is state setup in one wrapped action with
 * a fixed idempotency id, so a reload is a no-op. Also the in-browser contact-finder fake.
 */
import type { Db } from "@/lib/db/open";
import { nowMs } from "@/lib/clock";
import type { E2EConfig } from "./fakes-bridge";
import { runAction, type ActionContext } from "@/lib/db/action";
import { upsertAccount, addPerson } from "@/lib/research/accounts";
import { activeCriteria } from "@/lib/research/rubric";
import { storeSource, createSourceReader } from "@/lib/research/store";
import type { ContactFinderDeps, EmailChecker } from "@/lib/agents/contact-finder";
import type { ResearchClient } from "@/lib/contracts/research";
import type { Quarantine } from "@/lib/contracts/qx";

const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
const XSS_COMPANY = "<img src=x onerror=alert(1)>Acme";
const XSS_QUOTE = "<svg onload=alert(1)> Acme closes its books by hand every month end";
const XSS_PERSON = "<script>alert(1)</script>Jane Lee";

interface SourceSpec {
  url: string;
  text: string;
  daysOld: number;
}

export async function seedAccountForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  const kind = cfg.account;
  if (!kind) return;
  const ctx = ownerCtx(ws);
  const xss = kind === "xss";
  const company = xss ? XSS_COMPANY : "Acme";
  await upsertAccount(db, ctx, { domain: "acme.example", name: company, idempotencyId: `e2e-acct:${ws}` });
  const acct = await db.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = 'acme.example'", [ws]);
  const accountId = acct.rows[0]?.id;
  if (!accountId) return;

  const withPeople = kind !== "no_contacts";
  const jane = xss ? XSS_PERSON : "Jane Lee";
  let janeId: string | null = null;
  let priyaId: string | null = null;
  if (withPeople) {
    const j = await addPerson(db, ctx, { accountId, name: jane, title: "Head of Finance", email: "jane.lee@acme.example", idempotencyId: `e2e-jane:${ws}` });
    const p = await addPerson(db, ctx, { accountId, name: "Priya Shah", title: "Chief Financial Officer", email: "priya.shah@acme.example", idempotencyId: `e2e-priya:${ws}` });
    janeId = j.ok && j.data ? j.data.personId : null;
    priyaId = p.ok && p.data ? p.data.personId : null;
  }

  await runAction(db, ctx, {
    name: "e2e.seed.account",
    idempotencyId: `e2e-acct-research:${ws}`,
    subject: accountId,
    run: async (tx) => {
      const source = async (s: SourceSpec, outcome = "ok") => {
        const r = await tx.query<{ id: string }>(
          `insert into sources (workspace_id, url, host, kind, provenance, outcome, outcome_reason, media_type, snapshot_text,
                                content_hash, size_bytes, lang, truncated, fetched_at, published_at)
           values ($1, $2, $3, 'web_page', 'search', $4, $5, 'text/plain', $6, $7, 120, 'en', false,
                   case when $4 = 'ok' then now() - interval '1 hour' else now() end,
                   now() - make_interval(days => $8::int))
           returning id`,
          [
            ws,
            s.url,
            new URL(s.url).hostname,
            outcome,
            outcome === "ok" ? null : `couldn't read: ${outcome}`,
            outcome === "ok" ? s.text : null,
            outcome === "ok" ? `sha256-e2e-${s.url}` : null,
            s.daysOld,
          ],
        );
        return r.rows[0].id;
      };
      const claim = async (sourceId: string, text: string, quote: string, claimText: string, field = "company_name") => {
        const start = Math.max(0, text.indexOf(quote));
        const r = await tx.query<{ id: string }>(
          `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, stated_or_inferred, excerpt_found,
                                        source_id, quote_start, quote_end, checked_at)
           values ($1, 'acme.example', $2, $3, $4, 'stated', true, $5, $6, $7, now()) returning id`,
          [ws, field, claimText, quote, sourceId, start, start + quote.length],
        );
        return r.rows[0].id;
      };

      // The rubric's criteria: 1–8 met, 9 not met (with a card), 10 unknown; 3's page is gone.
      const QUOTES: Record<number, string> = {
        1: "Acme runs finance for twelve entities across three countries",
        7: "Acme is hiring a second operations analyst to reconcile invoices by hand",
        9: "Acme already uses an automated close tool for every entity",
      };
      const claims: Record<number, string> = {};
      for (const c of await activeCriteria(tx, ws)) {
        if (c.position === 10) {
          await tx.query(
            `insert into criterion_checks (workspace_id, account_id, criterion_id, state, checked_at)
             values ($1, $2, $3, 'unknown', now()) on conflict (account_id, criterion_id) do nothing`,
            [ws, accountId, c.id],
          );
          continue;
        }
        const quote = xss && c.position === 2 ? XSS_QUOTE : (QUOTES[c.position] ?? `Acme states criterion ${c.position} evidence plainly on this page`);
        const text = `On this page: ${quote}. More text follows.`;
        const days = Math.min(5, Math.floor(c.freshnessDays / 2));
        const spec = { url: `https://acme.example/evidence/${c.position}`, text, daysOld: days };
        const sid = await source(spec);
        const id = await claim(sid, text, quote, c.position === 9 ? "Acme already automates its close." : `Acme meets: ${c.label}.`);
        claims[c.position] = id;
        if (c.position === 3) await source(spec, "not_found"); // re-checked: the page is gone (D159)
        const state = c.position === 9 ? "not_met" : c.position === 3 ? "unknown" : "met";
        const date = await tx.query<{ d: string }>("select published_at::text as d from sources where id = $1", [sid]);
        await tx.query(
          `insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at)
           values ($1, $2, $3, $4, $5, $6, now()) on conflict (account_id, criterion_id) do nothing`,
          [ws, accountId, c.id, state, id, date.rows[0].d],
        );
      }
      await tx.query("update accounts set researched_at = now() where id = $1 and researched_at is null", [accountId]);
      if (!withPeople) return null;

      // People cards: Jane on the team page and in the trade press; Priya on the contact page.
      const teamText = `Jane Lee, Head of Finance at Acme, runs the month-end close for every entity. Write to jane.lee@acme.example about finance.`;
      const team = await source({ url: "https://acme.example/team", text: teamText, daysOld: 20 });
      const janeTeam = await claim(team, teamText, "Jane Lee, Head of Finance at Acme, runs the month-end close", "person_name: Jane Lee", "person_name");
      const pressText = `Jane Lee, Head of Finance at Acme, spoke about closing the books faster this year.`;
      const press = await source({ url: "https://trade-news.example/finance-leaders", text: pressText, daysOld: 10 });
      const janePress = await claim(press, pressText, "Jane Lee, Head of Finance at Acme, spoke about closing the books", "person_name: Jane Lee", "person_name");
      const contactText = `Priya Shah, Chief Financial Officer at Acme, owns the finance budget. Reach her at priya.shah@acme.example.`;
      const contact = await source({ url: "https://acme.example/contact", text: contactText, daysOld: 15 });
      const priyaCard = await claim(contact, contactText, "Priya Shah, Chief Financial Officer at Acme, owns the finance budget", "person_name: Priya Shah", "person_name");
      // BP-25 part 2: Wei Chen (VP Operations, user lead) on the team page too, for the Series A+
      // buying group; group "two" leaves him out (fewer than 3 roles).
      if (cfg.stage === "series_a_plus" && cfg.group !== "two") {
        const weiText = "Wei Chen, VP Operations at Acme, leads the team that reconciles invoices.";
        const wei = await source({ url: "https://acme.example/team/operations", text: weiText, daysOld: 20 });
        const weiCard = await claim(wei, weiText, "Wei Chen, VP Operations at Acme, leads the team", "person_name: Wei Chen", "person_name");
        await tx.query(
          `insert into people (workspace_id, account_id, name, title, role_reason, role_tag, source_claim_ids)
           values ($1, $2, 'Wei Chen', 'VP Operations', 'User lead: runs invoice reconciliation', 'user_lead', $3::uuid[])`,
          [ws, accountId, [weiCard]],
        );
      }
      if (cfg.counterSearches !== undefined) {
        await tx.query("update accounts set counter_searches = $2 where id = $1", [accountId, cfg.counterSearches]);
      }
      if (janeId) {
        await tx.query(
          `update people set role_reason = 'Champion: runs the month-end close', role_tag = 'champion', email_status = 'valid',
                  email_verified_via = 'published_source', email_checked_at = now(), region = 'us', source_claim_ids = $2::uuid[]
            where id = $1`,
          [janeId, [janeTeam, janePress]],
        );
      }
      if (priyaId) {
        await tx.query("update people set role_reason = 'Economic buyer: owns the finance budget', role_tag = 'economic_buyer', source_claim_ids = $2::uuid[] where id = $1", [
          priyaId,
          [priyaCard],
        ]);
      }

      const whyNow = "Acme is hiring a second analyst to reconcile invoices by hand.";
      await tx.query(
        `insert into account_hypotheses (workspace_id, account_id, sentence, why_them_claim, why_now_claim, rows, headline)
         values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
        [
          ws,
          accountId,
          "Acme closes its books by hand across many entities and is adding people to keep up.",
          claims[1],
          claims[7],
          JSON.stringify([
            { label: "Why them", text: "Acme runs finance for twelve entities by hand.", cardIds: [claims[1]] },
            { label: "Why now", text: whyNow, cardIds: [claims[7]] },
          ]),
          "Reach out to Acme this week",
        ],
      );
      return null;
    },
  });
}

/** The DNS-over-HTTPS fake: every domain has a mail server, or the network is down. */
export function fakeDohTransport(down?: boolean) {
  return async (url: string): Promise<{ status: number; body: unknown }> => {
    if (down) throw new Error("network down (e2e fake)");
    const name = new URL(url).searchParams.get("name") ?? "";
    return { status: 200, body: { Status: 0, Answer: [{ name, type: 15, data: `10 mx.${name}.` }] } };
  };
}

const OMAR_PAGE = {
  url: "https://acme.example/careers-team",
  text: "Omar Diaz, Senior Accountant at Acme, reconciles supplier invoices every single day.",
  quote: "Omar Diaz, Senior Accountant at Acme, reconciles supplier invoices every",
};

/**
 * The recorded contact-finder fake (findMore "one": Omar Diaz on a team page; "none": nobody).
 * Pages are stored through the real source store and read through the real reader; QX and the
 * role-mapping model are recorded answers. At the daily cost limit the search is refused.
 */
export function fakeContactFinderDeps(db: Db, ws: string, cfg: E2EConfig, verifier: EmailChecker): ContactFinderDeps {
  const pages = cfg.findMore === "one" ? [OMAR_PAGE] : [];
  const research: ResearchClient = {
    async search() {
      if (cfg.seedCost === "at_cap") return { status: "refused", reason: "cost_cap" };
      return { status: "ok", results: pages.map((p) => ({ url: p.url, title: "Team", pageAge: null })), dropped: 0 };
    },
    allowUserUrl() {},
    async fetch(url: string) {
      const p = pages.find((x) => x.url === url);
      const r = await storeSource(db, { ws, url, provenance: "search", mediaType: "text/plain", text: p?.text ?? null, fetchedAt: nowMs(), errorCode: p ? null : "not_found" });
      if (!r.ok) return { status: "refused", reason: "linkedin" };
      return { status: "stored", sourceId: r.sourceId, outcome: r.outcome };
    },
  } as ResearchClient;
  const qx: Quarantine = {
    async extract(input) {
      const p = pages.find((x) => x.url === input.url);
      return {
        ok: true,
        output: {
          url: input.url ?? null,
          published_at: null,
          company_domain: "acme.example",
          source_type: input.kind,
          facts: p ? [{ field: "person_name", value: "Omar Diaz", quote: p.quote }] : [],
          injection_suspected: false,
          followable_urls: [],
        },
      };
    },
  } as Quarantine;
  return {
    research,
    sources: createSourceReader(db, ws),
    qx,
    verifier,
    async mapRoles(input) {
      return {
        contacts: input.candidates
          .filter((c) => c.quote.includes("Omar Diaz"))
          .slice(0, 1)
          .map((c) => ({
            name: "Omar Diaz",
            title: "Senior Accountant",
            role_tag: "daily_user",
            function: "finance",
            role_reason: "Senior Accountant: reconciles invoices every day",
            card_ids: [c.cardId],
          })),
      };
    },
  };
}
