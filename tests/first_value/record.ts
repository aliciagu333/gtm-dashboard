// BP-10 benchmark fixtures (D432): writes tests/first_value/fixtures/<slug>/{world,model,meta}.json
// for the 20 companies in companies.json, then replays each one through runFirstValue to check it.
//
// Cloud build threads have no network and no Claude key (R37), so these fixtures are SCRIPTED,
// not recorded from the live web: each benchmark company's own page is a short description built
// from companies.json (public facts: name, site, industry), the candidate companies are invented
// `.example` businesses, and every model reply is a scripted reply in the real Messages API shape
// that passes the same validators the live replies must pass (QX shape and quote check, profiler
// and preview parsers). Each call's delay is modelled on typical live latencies (web fetch 1.5-3 s,
// search 3-5 s, QX 4-6 s, a small preview call 6-9 s), with a fixed per-company spread. The live
// benchmark (tooling/first-value-live.mjs, Alicia's key) is what measures the real web; until she
// has run it the build log says "passing; live p90 pending" (D430).
//
// Run: pnpm exec tsx tests/first_value/record.ts   (deterministic: re-running rewrites the same files)
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadCompanies, fixtureDir, loadFixture, fixtureResearch, fixtureModel, p90, type BenchmarkCompany, type FakeClock } from "./harness";
import { modelForTier } from "../../src/lib/ai/registry";
import { firstValueQueries } from "../../src/lib/first-value/run";
import type { CompanyStage } from "../../src/lib/contracts/stage-config";

const RECORDED_AT = "2026-12-08";

/** Who each benchmark company sells to and why, in the words a founder would confirm at setup. */
const BUYERS: Record<string, { customer: string; value: string }> = {};
function buyerFor(c: BenchmarkCompany): { customer: string; value: string } {
  return BUYERS[c.slug] ?? { customer: `teams that buy ${c.industry}`, value: `less manual work with ${c.industry}` };
}

const PREFIXES = ["Northwind", "Bluefin", "Cedar", "Harbor", "Juniper", "Maple", "Orbit", "Quarry"];
const KINDS = ["logistics", "dental clinics", "accounting", "retail", "insurance", "travel", "education", "healthcare"];

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

const smallModel = modelForTier("small").id;
const midModel = modelForTier("mid").id;

function reply(model: string, text: string, outTokens = 220): Record<string, unknown> {
  return {
    id: `msg_fixture_${hash(text).toString(16)}`,
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 900, output_tokens: outTokens },
  };
}

function qxReply(url: string, domain: string | null, facts: Array<{ field: string; value: string; quote: string }>): string {
  return JSON.stringify({ url, published_at: null, company_domain: domain, source_type: "web_page", facts, injection_suspected: false, followable_urls: [] });
}

interface Candidate {
  name: string;
  domain: string;
  url: string;
  text: string;
  outcome: "ok" | "blocked";
  facts: Array<{ field: string; value: string; quote: string }>;
}

function candidate(c: BenchmarkCompany, i: number): Candidate {
  const h = hash(`${c.slug}:${i}`);
  const prefix = PREFIXES[(h + i) % PREFIXES.length];
  const kind = KINDS[(h >>> 3) % KINDS.length];
  const name = `${prefix} ${kind.replace(/^./, (x) => x.toUpperCase())}`;
  const domain = `${prefix.toLowerCase()}-${kind.split(" ")[0]}-${c.slug}.example`;
  const url = `https://${domain}/news`;
  const s1 = `${name} serves ${kind} companies across North America from three regional offices.`;
  const s2 = `This spring ${name} opened a new support team in Denver to handle growth.`;
  const s3 = `${name} now works with ${c.name} style tools for its ${kind} customers every day.`;
  const s4 = `Customers like Acme ${kind.split(" ")[0]} use ${name} for faster weekly reporting.`;
  const text = [s1, s2, s3, s4].join(" ");
  const facts = [
    { field: "company_name", value: name, quote: s1.replace(/\.$/, "").split(" ").slice(0, 10).join(" ") },
    { field: "change_title", value: "Opened a new support team in Denver", quote: s2.replace(/\.$/, "").split(" ").slice(0, 13).join(" ") },
    { field: "integration_named", value: `${c.industry} tools`, quote: s3.replace(/\.$/, "").split(" ").slice(0, 12).join(" ") },
    { field: "customer_named", value: `Acme ${kind.split(" ")[0]}`, quote: s4.replace(/\.$/, "").split(" ").slice(0, 11).join(" ") },
  ];
  return { name, domain, url, text, outcome: i === 1 ? "blocked" : "ok", facts };
}

function build(c: BenchmarkCompany) {
  const spread = 1 + (hash(c.slug) % 40) / 100; // 1.00-1.39: some companies are slower to read
  const ms = (base: number) => Math.round(base * spread);
  const buyer = buyerFor(c);
  const siteText = [
    `${c.name} builds ${c.industry} for growing companies of every size today.`,
    `Our customers are ${buyer.customer} who want ${buyer.value} every week.`,
    `Teams choose ${c.name} because it saves hours of manual work each week.`,
  ].join(" ");
  const siteFacts = [
    { field: "company_name", value: c.name, quote: siteText.split(" ").slice(0, 9).join(" ") },
    { field: "product_category", value: c.industry, quote: siteText.split(". ")[0].split(" ").slice(0, 11).join(" ") },
  ];
  const queries = firstValueQueries(buyer, c.benchmarkStage as CompanyStage);
  const cands = [0, 1, 2, 3, 4].map((i) => candidate(c, i));
  const delays: Record<string, number> = { [c.url]: ms(2400) };
  queries.forEach((q, i) => (delays[`search:${q}`] = ms(3600 + 400 * i)));
  for (const k of cands) delays[k.url] = ms(1800);
  const world = {
    searches: [
      { query: queries[0], hits: cands.slice(0, 3).map((k) => ({ url: k.url, title: k.name, pageAge: null })) },
      { query: queries[1], hits: cands.slice(2, 4).map((k) => ({ url: k.url, title: k.name, pageAge: null })) },
      { query: queries[2], hits: [{ url: cands[4].url, title: cands[4].name, pageAge: null }] },
    ],
    pages: [{ url: c.url, text: siteText, outcome: "ok" as const }, ...cands.map((k) => ({ url: k.url, text: k.outcome === "ok" ? k.text : "", outcome: k.outcome }))],
    delays,
  };
  const model = [
    { match: `Document URL: ${c.url}`, delayMs: ms(4200), response: reply(smallModel, qxReply(c.url, new URL(c.url).hostname.replace(/^www\./, ""), siteFacts)) },
    {
      match: "Facts from the website",
      delayMs: ms(5200),
      response: reply(midModel, JSON.stringify({ product: c.industry, customer: buyer.customer, value: buyer.value, offering_kind: "product" })),
    },
    ...cands
      .filter((k) => k.outcome === "ok")
      .flatMap((k) => [
        { match: `Document URL: ${k.url}`, delayMs: ms(4800), response: reply(smallModel, qxReply(k.url, k.domain, k.facts)) },
        {
          match: `first-value preview for ${k.domain}`,
          delayMs: ms(6800),
          response: reply(
            smallModel,
            JSON.stringify({
              subject: `${k.name} and ${c.industry}`,
              body: `Hi {first_name},\n\nSaw that ${k.name} opened a new support team in Denver this spring. ${c.name} helps ${buyer.customer} get ${buyer.value}. Worth a short call next week?\n\n{first_name}`,
            }),
          ),
        },
      ]),
  ];
  const meta = {
    recordedAt: RECORDED_AT,
    siteUrl: c.url,
    notes: "Scripted fixture (D432): no network or key in the cloud build. The company's own page is a description from companies.json; candidates are invented .example businesses; replies are scripted in the Messages API shape. The live run measures the real web.",
  };
  return { world, model, meta };
}

async function main() {
  const { openMemoryDb } = await import("../support/db");
  const { runFirstValue } = await import("../../src/lib/first-value/run");
  const times: number[] = [];
  for (const c of loadCompanies()) {
    const dir = fixtureDir(c.slug);
    mkdirSync(dir, { recursive: true });
    const f = build(c);
    writeFileSync(path.join(dir, "world.json"), JSON.stringify(f.world, null, 1) + "\n");
    writeFileSync(path.join(dir, "model.json"), JSON.stringify(f.model, null, 1) + "\n");
    writeFileSync(path.join(dir, "meta.json"), JSON.stringify(f.meta, null, 1) + "\n");
    // Replay it once: every fixture must give 3 accounts.
    const fx = loadFixture(c.slug);
    const clock: FakeClock = { now: Date.parse("2026-12-07T17:00:00.000Z") };
    const start = clock.now;
    const r = fixtureResearch(fx.world, clock);
    const db = await openMemoryDb();
    try {
      const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
      const out = await runFirstValue(db, { role: "owner", ws, actorId: null }, {
        siteUrl: c.url,
        stage: c.benchmarkStage,
        nowMs: () => clock.now,
        research: r.client,
        sources: r.sources,
        model: fixtureModel(fx.model, clock),
        idempotencyId: `record:${c.slug}`,
      });
      times.push(clock.now - start);
      console.log(`${c.slug}: ${out.accounts.length} accounts in ${Math.round((clock.now - start) / 1000)} s${out.message ? ` (${out.message})` : ""}`);
    } finally {
      await db.close();
    }
  }
  console.log(`p90 ${Math.round(p90(times) / 1000)} s over ${times.length} companies`);
}

void main();
