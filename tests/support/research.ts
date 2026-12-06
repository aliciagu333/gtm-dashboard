// Shared helpers for BP-03b research tests (tests/bugs, tests/acceptance under vitest).
// Recorded web search / web fetch response shapes, copied from Anthropic's web fetch and web
// search tool docs (platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool and
// …/web-search-tool, read 2026-12-06, D158): server_tool_use, web_fetch_tool_result with a
// web_fetch_result document (HTML arrives as text/plain), web_fetch_tool_result_error with an
// error_code, web_search_tool_result with url/title/encrypted_content/page_age (no snippet), and
// usage.server_tool_use.{web_search_requests, web_fetch_requests}.
// Imports src by relative path so it loads the same way as tests/support/ai.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Transport } from "../../src/lib/ai/client";
import type { Db } from "../../src/lib/db/open";
import type { PgClient } from "../../src/lib/db/client";
import { okBody } from "./ai";

/** A realistic fixed instant (D153, D154): no Date.now()/new Date() in tests. */
export const NOW = Date.parse("2026-12-06T12:00:00.000Z");
export const RETRIEVED_AT = "2026-12-06T11:59:58Z";

const PAGES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "web", "pages");

/** A recorded page fixture's text (what web fetch returns, or HTML the browser holds). */
export function page(name: string): string {
  return readFileSync(path.join(PAGES, name), "utf8");
}

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

/** A successful web fetch turn: the tool call, the fetched document, then the model's own text. */
export function fetchOk(opts: {
  url: string;
  /** The URL the fetch ended on, if it differs (a redirect). */
  finalUrl?: string;
  text: string;
  title?: string;
  mediaType?: string;
  modelText?: string;
  extraBlocks?: unknown[];
}): Record<string, unknown> {
  const body = okBody(
    "end_turn",
    [
      { type: "server_tool_use", id: "srvtoolu_fetch1", name: "web_fetch", input: { url: opts.url } },
      {
        type: "web_fetch_tool_result",
        tool_use_id: "srvtoolu_fetch1",
        content: {
          type: "web_fetch_result",
          url: opts.finalUrl ?? opts.url,
          content: {
            type: "document",
            source: { type: "text", media_type: opts.mediaType ?? "text/plain", data: opts.text },
            title: opts.title ?? "Page",
          },
          retrieved_at: RETRIEVED_AT,
        },
      },
      ...(opts.extraBlocks ?? []),
      { type: "text", text: opts.modelText ?? "I fetched the page." },
    ],
    { input_tokens: 1200, output_tokens: 40 },
  );
  (body.usage as Record<string, unknown>).server_tool_use = { web_fetch_requests: 1 };
  return body;
}

/** A web fetch turn whose tool call failed with one of the documented error codes. */
export function fetchError(url: string, errorCode: string): Record<string, unknown> {
  return okBody("end_turn", [
    { type: "server_tool_use", id: "srvtoolu_fetch1", name: "web_fetch", input: { url } },
    {
      type: "web_fetch_tool_result",
      tool_use_id: "srvtoolu_fetch1",
      content: { type: "web_fetch_tool_result_error", error_code: errorCode },
    },
    { type: "text", text: "I could not fetch that page." },
  ]);
}

export interface Hit {
  url: string;
  title?: string;
  page_age?: string | null;
}

/** A web search turn: results carry url, title, page_age and encrypted content, never a snippet. */
export function searchOk(
  hits: Hit[],
  opts: { requests?: number; citedText?: string; inputTokens?: number; outputTokens?: number } = {},
): Record<string, unknown> {
  const body = okBody(
    "end_turn",
    [
      { type: "server_tool_use", id: "srvtoolu_search1", name: "web_search", input: { query: "acme berlin" } },
      {
        type: "web_search_tool_result",
        tool_use_id: "srvtoolu_search1",
        content: hits.map((h) => ({
          type: "web_search_result",
          url: h.url,
          title: h.title ?? "Result",
          encrypted_content: "EqgfCioIARgBIiQ3YTAw",
          page_age: h.page_age ?? null,
        })),
      },
      {
        type: "text",
        text: "Here is what I found.",
        citations: opts.citedText
          ? [
              {
                type: "web_search_result_location",
                url: hits[0]?.url ?? "",
                title: hits[0]?.title ?? "Result",
                encrypted_index: "Eo8BCioIAhgBIiQy",
                cited_text: opts.citedText,
              },
            ]
          : [],
      },
    ],
    { input_tokens: opts.inputTokens ?? 900, output_tokens: opts.outputTokens ?? 60 },
  );
  (body.usage as Record<string, unknown>).server_tool_use = { web_search_requests: opts.requests ?? 1 };
  return body;
}

export interface Captured {
  url: string;
  body: Record<string, unknown>;
}

/** A transport that records every request and answers from a queue (the last answer repeats). */
export function recording(responses: Array<Record<string, unknown>>, log?: string[]): {
  transport: Transport;
  requests: Captured[];
} {
  const requests: Captured[] = [];
  let i = 0;
  const transport: Transport = async ({ url, body }) => {
    log?.push("call");
    requests.push({ url, body: JSON.parse(JSON.stringify(body)) as Record<string, unknown> });
    const b = responses[Math.min(i, responses.length - 1)];
    i++;
    return { status: 200, headers: { "request-id": `req_${i}` }, body: b };
  };
  return { transport, requests };
}

export interface CostCall {
  kind: "reserve" | "settle";
  usd: number;
  id?: string;
}

/**
 * A fake of BP-03d's reservation (src/lib/cost/reservation.ts): the same result shapes as its
 * reserve() and settle(), so the research client takes thin closures over the real ledger.
 * Records every reserve and settle; refuses with BP-03d's cost_cap refusal when told to.
 */
export function costBook(opts: { refuse?: boolean } = {}, log?: string[]) {
  const calls: CostCall[] = [];
  let n = 0;
  return {
    calls,
    reserve: async (usd: number, _meta?: unknown) => {
      log?.push("reserve");
      calls.push({ kind: "reserve", usd });
      if (opts.refuse) {
        return { ok: false as const, code: "cost_cap" as const, message: "You reached today's research limit.", resetsAtMs: NOW + 3_600_000 };
      }
      n++;
      return { ok: true as const, ledgerId: `ledger_${n}` };
    },
    settle: async (ledgerId: string, usd: number) => {
      log?.push("settle");
      calls.push({ kind: "settle", usd, id: ledgerId });
    },
  };
}

/** Row counts of every table in the public schema (to prove a run changed nothing else). */
export async function tableCounts(db: Db): Promise<Record<string, number>> {
  const t = await db.query<{ name: string }>(
    "select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1",
  );
  const out: Record<string, number> = {};
  for (const { name } of t.rows) {
    const r = await db.query<{ n: number }>(`select count(*)::int as n from "${name}"`);
    out[name] = Number(r.rows[0].n);
  }
  return out;
}

/**
 * Raw insert of a sources row (constraint tests only; product code stores through storeSource).
 * The column names are DATA_MODEL §3b (D159). Defaults describe a readable page.
 */
export async function insertSourceRaw(tx: PgClient | Db, ws: string, cols: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = {
    workspace_id: ws,
    url: "https://acme.example/news/berlin",
    host: "acme.example",
    kind: "web_page",
    provenance: "user",
    outcome: "ok",
    media_type: "text/plain",
    snapshot_text: "Acme will open a new engineering office in Berlin next spring.",
    content_hash: "sha256-test",
    size_bytes: 62,
    lang: "en",
    truncated: false,
    fetched_at: "2026-12-06T11:59:58Z",
    ...cols,
  };
  const keys = Object.keys(row);
  const r = await tx.query<{ id: string }>(
    `insert into sources (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    keys.map((k) => row[k]),
  );
  return r.rows[0].id;
}

/** Raw insert of an evidence_claims row (constraint tests only). Column names: DATA_MODEL §3b. */
export async function insertClaimRaw(tx: PgClient | Db, ws: string, cols: Record<string, unknown>): Promise<string> {
  const row: Record<string, unknown> = {
    workspace_id: ws,
    subject: "acme.example",
    claim_text: "Acme is opening a Berlin engineering office.",
    quote: "Acme will open a new engineering office in Berlin next spring",
    stated_or_inferred: "stated",
    excerpt_found: false,
    ...cols,
  };
  const keys = Object.keys(row);
  const r = await tx.query<{ id: string }>(
    `insert into evidence_claims (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    keys.map((k) => row[k]),
  );
  return r.rows[0].id;
}

/** The cheapest input price in the registry, so a cost lower bound holds whichever model runs. */
export function cheapestInputPerToken(registry: Array<{ inPerMTok: number }>): number {
  return Math.min(...registry.map((m) => m.inPerMTok)) / 1_000_000;
}

/** The first tool definition a captured request carried. */
export function toolsOf(c: Captured): Array<Record<string, unknown>> {
  return (c.body.tools as Array<Record<string, unknown>> | undefined) ?? [];
}
