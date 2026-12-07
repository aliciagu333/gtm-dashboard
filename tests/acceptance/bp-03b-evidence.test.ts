// BP-03b acceptance: sources and evidence_claims (DATA_MODEL §3b, D159), "couldn't read"
// outcomes and the verified rule (GC-F4). Column names come from DATA_MODEL §3b.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, rawClient, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import {
  NOW,
  page,
  wsOf,
  fetchOk,
  fetchError,
  searchOk,
  recording,
  costBook,
  insertSourceRaw,
  insertClaimRaw,
} from "../support/research";
import { createResearchClient } from "@/lib/research/client";
import { storeSource, storeClaim, isClaimVerified, reverifyClaim } from "@/lib/research/store";
import { MIGRATIONS, maxVersion } from "@/lib/db/migrations";
import { runMigrations } from "@/lib/db/migrate";
import type { PgliteClient } from "@/lib/db/client";
import type { Transport } from "@/lib/ai/client";

let db: Db | null = null;
let raw: PgliteClient | null = null;
afterEach(async () => {
  await db?.close();
  await raw?.close();
  db = null;
  raw = null;
});

const URL_A = "https://acme.example/news/berlin";
const QUOTE = "Acme will open a new engineering office in Berlin next spring";

function client(d: Db, ws: string, transport: Transport) {
  const cost = costBook();
  return createResearchClient({ db: d, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
}

async function rejects(p: Promise<unknown>): Promise<boolean> {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
}

describe("BP-03b no LinkedIn evidence (GC-G1)", () => {
  it("an evidence row whose source host is linkedin.com or lnkd.in is rejected", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "Given an evidence row whose source host is linkedin.com or lnkd.in Then it is rejected"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    // Through the store: refused, nothing written.
    for (const url of ["https://www.linkedin.com/company/acme", "https://lnkd.in/abc123", "https://uk.linkedin.com/in/dana"]) {
      const r = await storeSource(db, { ws, url, provenance: "founder_input", mediaType: "text/plain", text: page("article.txt"), fetchedAt: "2026-12-06T11:59:58Z" });
      expect(r.ok).toBe(false);
    }
    // And by the database itself, whatever the code does (url and host checks).
    expect(await rejects(insertSourceRaw(db, ws, { url: "https://www.linkedin.com/company/acme", host: "linkedin.com" }))).toBe(true);
    expect(await rejects(insertSourceRaw(db, ws, { url: "https://LNKD.IN/abc", host: "lnkd.in" }))).toBe(true);
    expect(await rejects(insertSourceRaw(db, ws, { url: "https://acme.example/x", host: "linkedin.com" }))).toBe(true);
    const n = await db.query<{ n: number }>("select count(*)::int as n from sources");
    expect(n.rows[0].n).toBe(0);
  });
});

describe("BP-03b excerpt must be on the fetched page (GC-F4)", () => {
  it("a fact whose excerpt is not on the fetched page cannot be stored as verified", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "it cannot be stored as verified"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const s = await storeSource(db, { ws, url: URL_A, provenance: "user", mediaType: "text/plain", text: page("article.txt"), fetchedAt: "2026-12-06T11:59:58Z" });
    expect(s.ok).toBe(true);

    const missing = await storeClaim(db, {
      ws,
      url: URL_A,
      subject: "acme.example",
      claimText: "Acme is opening an office in Paris.",
      quote: "Acme will open a new engineering office in Paris next spring",
      statedOrInferred: "stated",
    });
    expect(missing.ok && missing.verified).toBe(false);
    if (missing.ok) expect(await isClaimVerified(db, missing.claimId)).toBe(false);
    const v = await db.query<{ n: number }>("select count(*)::int as n from evidence_claims where excerpt_found");
    expect(v.rows[0].n).toBe(0);

    // The same call with the excerpt that is on the page is verified, with offsets into the snapshot.
    const found = await storeClaim(db, {
      ws,
      url: URL_A,
      subject: "acme.example",
      claimText: "Acme is opening a Berlin engineering office.",
      quote: "it will open a new engineering office in Berlin next spring",
      statedOrInferred: "stated",
    });
    expect(found.ok && found.verified).toBe(true);
    if (!found.ok) return;
    expect(await isClaimVerified(db, found.claimId)).toBe(true);
    const row = await db.query<{ quote_start: number; quote_end: number; snapshot_text: string; checked_at: string | null }>(
      "select c.quote_start, c.quote_end, s.snapshot_text, c.checked_at from evidence_claims c join sources s on s.id = c.source_id where c.id = $1",
      [found.claimId],
    );
    const r = row.rows[0];
    expect(r.snapshot_text.slice(r.quote_start, r.quote_end)).toBe("it will open a new engineering office in Berlin next spring");
    expect(r.checked_at).not.toBeNull();
  });

  it("a fact without a found excerpt cannot be stored as verified, even by a direct write", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "a fact without a found excerpt cannot be stored as verified"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const unreadable = await insertSourceRaw(db, ws, { outcome: "js_required", outcome_reason: "empty shell", snapshot_text: null, content_hash: null });
    expect(await rejects(insertClaimRaw(db, ws, { source_id: unreadable, excerpt_found: true }))).toBe(true);
  });
});

describe("BP-03b a search snippet is a lead, not evidence (WEB-20)", () => {
  it("a search snippet that is not in the fetched page text is not accepted as evidence", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "it is not accepted as evidence"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const snippet = "Acme is hiring two hundred engineers in Lisbon and Madrid this winter";
    const { transport } = recording([
      searchOk([{ url: URL_A, title: "Acme news" }], { citedText: snippet }),
      fetchOk({ url: URL_A, text: page("article.txt") }),
    ]);
    const c = client(db, ws, transport);
    const s = await c.search("acme hiring");
    expect(s.status).toBe("ok");

    // Before any fetch, the search result alone is not a source: no evidence.
    const early = await storeClaim(db, { ws, url: URL_A, subject: "acme.example", claimText: "Acme is hiring in Lisbon.", quote: snippet, statedOrInferred: "stated" });
    expect(early.ok).toBe(false);

    await c.fetch(URL_A);
    const late = await storeClaim(db, { ws, url: URL_A, subject: "acme.example", claimText: "Acme is hiring in Lisbon.", quote: snippet, statedOrInferred: "stated" });
    expect(late.ok && late.verified).toBe(false);
    const v = await db.query<{ n: number }>("select count(*)::int as n from evidence_claims where excerpt_found");
    expect(v.rows[0].n).toBe(0);
  });
});

describe("BP-03b couldn't read outcomes (WEB-09, WEB-10, WEB-13, WEB-23)", () => {
  const cases: Array<{ fixture: string; outcome: string; quote: string }> = [
    { fixture: "spa-shell.txt", outcome: "js_required", quote: "You need to enable JavaScript to run this app." },
    { fixture: "challenge.txt", outcome: "blocked", quote: "acme.example needs to review the security of your connection before proceeding" },
    { fixture: "paywall.txt", outcome: "partial", quote: "Acme, the payments startup, has raised a new funding round to grow its team" },
    { fixture: "soft-404.txt", outcome: "not_found", quote: "Sorry, we couldn't find the page you're looking for." },
  ];
  for (const k of cases) {
    it(`${k.fixture}: the outcome is couldn't read (${k.outcome}) with the reason, and no fact is stored`, async () => {
      // @spec: prompts/BP-03b-web-research-sources.md "with the reason, and no fact is stored"
      db = await openMemoryDb();
      const ws = await wsOf(db);
      const { transport } = recording([fetchOk({ url: URL_A, text: page(k.fixture) })]);
      const c = client(db, ws, transport);
      c.allowUserUrl(URL_A);
      const f = await c.fetch(URL_A);
      expect(f.status).toBe("stored");
      if (f.status === "stored") expect(f.outcome).toBe(k.outcome);
      const src = await db.query<{ outcome: string; outcome_reason: string | null }>("select outcome, outcome_reason from sources");
      expect(src.rows[0].outcome).toBe(k.outcome);
      expect((src.rows[0].outcome_reason ?? "").length).toBeGreaterThan(0);

      const claim = await storeClaim(db, { ws, url: URL_A, subject: "acme.example", claimText: "x", quote: k.quote, statedOrInferred: "stated" });
      expect(claim.ok).toBe(false);
      const n = await db.query<{ n: number }>("select count(*)::int as n from evidence_claims");
      expect(n.rows[0].n).toBe(0);
    });
  }

  it("a fetch tool error is a couldn't read outcome carrying its error code", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "with the reason, and no fact is stored"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const { transport } = recording([fetchError(URL_A, "url_not_accessible")]);
    const c = client(db, ws, transport);
    c.allowUserUrl(URL_A);
    const f = await c.fetch(URL_A);
    expect(f.status).toBe("stored");
    const src = await db.query<{ outcome: string; outcome_reason: string | null; snapshot_text: string | null }>(
      "select outcome, outcome_reason, snapshot_text from sources",
    );
    expect(src.rows[0].outcome).not.toBe("ok");
    expect(src.rows[0].outcome_reason).toContain("url_not_accessible");
    expect(src.rows[0].snapshot_text).toBeNull();
  });

  it("a normal article and a non-English page are read, not flagged", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "a non-English page"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const de = "https://acme.example/de/presse";
    const { transport } = recording([fetchOk({ url: URL_A, text: page("article.txt") }), fetchOk({ url: de, text: page("german.txt") })]);
    const c = client(db, ws, transport);
    c.allowUserUrl(URL_A);
    c.allowUserUrl(de);
    await c.fetch(URL_A);
    await c.fetch(de);
    const rows = await db.query<{ url: string; outcome: string; lang: string | null }>("select url, outcome, lang from sources order by url");
    expect(rows.rows).toEqual([
      { url: de, outcome: "ok", lang: "de" },
      { url: URL_A, outcome: "ok", lang: "en" },
    ]);
  });
});

describe("BP-03b giant pages (WEB-21)", () => {
  it("a giant page is stored truncated, within the snapshot cap, with its real size recorded", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "a giant page"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const para = "Acme builds payment tools for small businesses across Europe and North America. ";
    const big = para.repeat(Math.ceil(400_000 / para.length)); // ~400 KB
    const { transport, requests } = recording([fetchOk({ url: URL_A, text: big })]);
    const c = client(db, ws, transport);
    c.allowUserUrl(URL_A);
    await c.fetch(URL_A);
    const { SNAPSHOT_MAX_CHARS } = await import("@/lib/research/snapshot");
    const r = await db.query<{ truncated: boolean; size_bytes: number; len: number }>(
      "select truncated, size_bytes, length(snapshot_text)::int as len from sources",
    );
    expect(r.rows[0].truncated).toBe(true);
    expect(r.rows[0].len).toBeLessThanOrEqual(SNAPSHOT_MAX_CHARS);
    expect(Number(r.rows[0].size_bytes)).toBeGreaterThanOrEqual(400_000);
    // The fetch itself asked Anthropic to cap the page's tokens.
    const tool = (requests[0].body.tools as Array<Record<string, unknown>>)[0];
    expect(Number(tool.max_content_tokens)).toBeGreaterThan(0);
  });
});

describe("BP-03b a page that changed since it was fetched (WEB-32)", () => {
  it("verification uses the stored snapshot, never a refetch, and stays stable", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "a page that changed since search"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const { transport, requests } = recording([
      fetchOk({ url: URL_A, text: page("article.txt") }),
      fetchOk({ url: URL_A, text: "Acme has postponed its plans for a Berlin office indefinitely." }),
    ]);
    const c = client(db, ws, transport);
    c.allowUserUrl(URL_A);
    await c.fetch(URL_A);
    const claim = await storeClaim(db, { ws, url: URL_A, subject: "acme.example", claimText: "Acme is opening a Berlin office.", quote: QUOTE.replace("Acme", "it"), statedOrInferred: "stated" });
    expect(claim.ok && claim.verified).toBe(true);
    if (!claim.ok) return;
    const original = await db.query<{ content_hash: string; fetched_at: string }>(
      "select s.content_hash, s.fetched_at::text as fetched_at from evidence_claims c join sources s on s.id = c.source_id where c.id = $1",
      [claim.claimId],
    );

    // The live page changes and is fetched again for other work; the claim still checks against its own snapshot.
    await c.fetch(URL_A);
    expect(requests).toHaveLength(2);
    const a = await reverifyClaim(db, claim.claimId);
    const b = await reverifyClaim(db, claim.claimId);
    expect(requests).toHaveLength(2); // re-verification made no call
    expect(a).toEqual(b);
    expect(a.verified).toBe(true);
    expect(a.contentHash).toBe(original.rows[0].content_hash);
  });
});

describe("BP-03b migrations and constraints", () => {
  it("sources and evidence_claims exist with constraints: URL required, excerpt required, host not LinkedIn", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "Migrations: sources and evidence_claims with constraints"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect(await rejects(insertSourceRaw(db, ws, { url: null }))).toBe(true); // URL required
    expect(await rejects(insertSourceRaw(db, ws, { outcome: "ok", snapshot_text: null }))).toBe(true); // ok needs a snapshot
    expect(await rejects(insertSourceRaw(db, ws, { outcome: "ok", content_hash: null }))).toBe(true); // ok needs a hash
    const src = await insertSourceRaw(db, ws);
    expect(await rejects(insertClaimRaw(db, ws, { source_id: null }))).toBe(true); // source required
    expect(await rejects(insertClaimRaw(db, ws, { source_id: src, quote: null }))).toBe(true); // excerpt required
    expect(
      await rejects(insertClaimRaw(db, ws, { source_id: src, quote: "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen" })),
    ).toBe(true); // at most 14 words
    expect(await rejects(insertClaimRaw(db, ws, { source_id: "00000000-0000-4000-8000-000000000000" }))).toBe(true); // must be a real source
    expect(typeof (await insertClaimRaw(db, ws, { source_id: src }))).toBe("string"); // a well-formed row is accepted
  });

  it("an existing database from the previous prompt upgrades with its data intact (upgrade fixture)", async () => {
    // @spec: prompts/BP-03b-web-research-sources.md "with upgrade fixtures"
    raw = await rawClient();
    const firstNew = MIGRATIONS.findIndex((m) => /create\s+table\s+(if\s+not\s+exists\s+)?sources\b/i.exec(m.sql) !== null);
    expect(firstNew).toBeGreaterThan(0);
    const previous = MIGRATIONS.slice(0, firstNew);
    await runMigrations(raw, previous);
    const w = await raw.query<{ id: string }>("insert into workspaces (name) values ('Saved') returning id");
    await raw.query(
      "insert into agent_runs (workspace_id, job_type, trace_id, model, prompt_version, request_id, status) values ($1, 'research', 't1', 'claude-haiku-5-5', 'r-v1', 'req_1', 'ok')",
      [w.rows[0].id],
    );

    const up = await runMigrations(raw, MIGRATIONS);
    expect(up.failed ?? null).toBeNull();
    const v = await raw.query<{ v: number }>("select max(version)::int as v from schema_version");
    expect(v.rows[0].v).toBe(maxVersion(MIGRATIONS));
    const runs = await raw.query<{ n: number }>("select count(*)::int as n from agent_runs where trace_id = 't1'");
    expect(runs.rows[0].n).toBe(1);
    const tables = await raw.query<{ t: string }>(
      "select table_name as t from information_schema.tables where table_schema = 'public' and table_name in ('sources','evidence_claims') order by 1",
    );
    expect(tables.rows.map((r) => r.t)).toEqual(["evidence_claims", "sources"]);
  });
});
