// BP-10 benchmark harness (tests-ahead draft, D431): replays one recorded first-value run per
// benchmark company on a fake clock, so CI measures time to 3 accounts without a key or the
// network (D430). The live run is a separate script Alicia starts with her own key.
//
// Fixture format, one folder per company: tests/first_value/fixtures/<slug>/
//   world.json  { searches: [{ query, hits }], pages: [{ url, text, outcome }], delays: { "<url>" | "search:<query>": ms } }
//               (the CT-1 ResearchWorld of tests/support/contracts/research.ts, plus how long each call took when recorded)
//   model.json  [{ match: string, delayMs: number, response: <Anthropic Messages API response body> }]
//               a reply is used once, for the first unused entry whose `match` occurs in the request body
//   meta.json   { recordedAt: ISO date, siteUrl, notes? }
// Recording: the builder records public pages and Claude replies once (BP-10 step 4) and never
// stores a key, a cookie or anything that is not on the public page.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { createFakeResearch, type ResearchWorld } from "../support/contracts/research";
import type { ResearchClient, SourceReader } from "../../src/lib/contracts/research";
import type { Transport } from "../../src/lib/ai/client";
import type { CompanyStage } from "../../src/lib/contracts/stage-config";

export interface BenchmarkCompany {
  slug: string;
  name: string;
  url: string;
  industry: string;
  benchmarkStage: CompanyStage;
}

export interface Fixture {
  slug: string;
  world: ResearchWorld & { delays: Record<string, number> };
  model: Array<{ match: string; delayMs: number; response: Record<string, unknown> }>;
  meta: { recordedAt: string; siteUrl: string; notes?: string };
}

export interface FakeClock {
  now: number;
}

const DIR = path.join(ROOT, "tests", "first_value");

export function loadCompanies(): BenchmarkCompany[] {
  return (JSON.parse(readFileSync(path.join(DIR, "companies.json"), "utf8")) as { companies: BenchmarkCompany[] }).companies;
}

export function fixtureDir(slug: string): string {
  return path.join(DIR, "fixtures", slug);
}

export function hasFixture(slug: string): boolean {
  return ["world.json", "model.json", "meta.json"].every((f) => existsSync(path.join(fixtureDir(slug), f)));
}

export function loadFixture(slug: string): Fixture {
  const read = (f: string) => JSON.parse(readFileSync(path.join(fixtureDir(slug), f), "utf8")) as unknown;
  return { slug, world: read("world.json") as Fixture["world"], model: read("model.json") as Fixture["model"], meta: read("meta.json") as Fixture["meta"] };
}

/** The CT-1 research fake over the recorded web; each call moves the fake clock by its recorded time. */
export function fixtureResearch(world: Fixture["world"], clock: FakeClock): { client: ResearchClient; sources: SourceReader } {
  const subject = createFakeResearch(world);
  const client: ResearchClient = {
    async search(query, opts) {
      clock.now += world.delays[`search:${query}`] ?? 0;
      return subject.client.search(query, opts);
    },
    allowUserUrl(url) {
      subject.client.allowUserUrl(url);
    },
    async fetch(url) {
      clock.now += world.delays[url] ?? 0;
      return subject.client.fetch(url);
    },
  };
  return { client, sources: subject.sources };
}

/** A model transport that replays the recorded replies; an unmatched request fails loudly. */
export function fixtureModel(model: Fixture["model"], clock: FakeClock): Transport {
  const used = new Set<number>();
  return async (req) => {
    const body = JSON.stringify(req.body);
    const i = model.findIndex((m, k) => !used.has(k) && body.includes(m.match));
    if (i < 0) return { status: 500, headers: {}, body: { type: "error", error: { type: "api_error", message: "no recorded reply matches this request (fixture out of date)" } } };
    used.add(i);
    clock.now += model[i].delayMs;
    return { status: 200, headers: {}, body: model[i].response };
  };
}

/** 90th percentile (nearest rank). */
export function p90(values: number[]): number {
  if (!values.length) return Number.NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.ceil(0.9 * s.length) - 1];
}

export const FIVE_MINUTES_MS = 5 * 60_000;
