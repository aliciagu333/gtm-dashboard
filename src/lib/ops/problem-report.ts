/**
 * "Report a problem" (BP-09b, contract HELP.report; SEC-52, DB-92). Builds a report from the app
 * version, the browser, the redacted diagnostics log and the founder's own words, with every key,
 * token, email address and prospect name removed. The report is shown for review and leaves only
 * when the founder opens the prefilled GitHub issue link or presses "Copy" — the app never sends
 * it anywhere by itself. A copy is kept on this device (settings_local) with one audit row that
 * holds no report text.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { DiagnosticRow } from "../db/diagnostics";
import { nowMs } from "../clock";
import { redactSecrets } from "../diagnostics/redact";

/** The public repository founders file issues on. */
export const ISSUE_REPO = "aliciagu333/gtm-dashboard";
export const ISSUE_NEW_URL = `https://github.com/${ISSUE_REPO}/issues/new`;
/** Longest prefilled issue link (whole URL); longer reports are shortened and offered via Copy. */
export const ISSUE_LINK_MAX_CHARS = 6000;
export const EMPTY_DESCRIPTION_MESSAGE = "Describe what happened first, in a sentence or two.";
const SHORTENED_NOTE =
  "\n\n[This report was shortened to fit the link. Press Copy in the app for the full report and paste it here.]";
const STORE_PREFIX = "help.report:";

export interface ProblemReportInput {
  version: string;
  userAgent: string;
  diagnostics: Pick<DiagnosticRow, "at" | "code" | "context">[];
  description: string;
  /** Prospect, company and founder names to hide wherever they appear. */
  redactNames: string[];
}

export interface ProblemReport {
  id: string;
  title: string;
  text: string;
}

export type BuildResult = { ok: true; report: ProblemReport } | { ok: false; message: string };

// ---- redaction ------------------------------------------------------------------------

const SECRET_PATTERNS: [RegExp, string][] = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [token]"],
  [/\bsk-[A-Za-z0-9_-]{4,}/g, "[key]"], // Anthropic and other "sk-" keys
  [/\bAIza[0-9A-Za-z_-]{10,}/g, "[key]"], // Google API keys
  [/\bya29\.[0-9A-Za-z._-]+/g, "[token]"], // Google access tokens
  [/\b1\/\/[0-9A-Za-z_-]{10,}/g, "[token]"], // Google refresh tokens
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/g, "[token]"], // JWTs / ID tokens
  [/\bgh[opsur]_[A-Za-z0-9]{10,}/g, "[token]"], // GitHub tokens
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, "[token]"],
  [/[A-Za-z0-9+/=_]{40,}/g, "[token]"], // any other long opaque string
];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** Diagnostics context keys whose values may name a person or hold message text. */
const SENSITIVE_KEY =
  /name|person|company|account|email|mail|recipient|subject|body|domain|title|address|phone|note|text|message|token|key|secret|(?:^|_)(?:to|from|cc|bcc)(?:$|_)/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Remove keys, tokens, email addresses and the given names from free text. */
export function redactText(text: string, names: string[]): string {
  // The shared redactor first (SEC-52, one redaction path), then the wider report-only patterns.
  let out = String(redactSecrets(text));
  for (const [re, sub] of SECRET_PATTERNS) out = out.replace(re, sub);
  out = out.replace(EMAIL, "[email]");
  const sorted = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(name)}(?![A-Za-z0-9])`, "gi"), "[name]");
  }
  return out;
}

function redactContext(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[hidden]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redactContext(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) && typeof v !== "number" && typeof v !== "boolean" ? "[hidden]" : redactContext(v, depth + 1);
    }
    return out;
  }
  return value;
}

// ---- browser ------------------------------------------------------------------------

/** A short, plain browser name ("Safari 19.0 on macOS") rather than the full user-agent string. */
export function describeBrowser(ua: string): string {
  const pick = (re: RegExp) => re.exec(ua)?.[1];
  let browser = "Unknown browser";
  const edge = pick(/Edg\/([\d.]+)/);
  const firefox = pick(/Firefox\/([\d.]+)/);
  const chrome = pick(/Chrome\/([\d.]+)/);
  const safari = /Safari\//.test(ua) ? pick(/Version\/([\d.]+)/) : undefined;
  if (edge) browser = `Edge ${edge.split(".")[0]}`;
  else if (firefox) browser = `Firefox ${firefox.split(".")[0]}`;
  else if (chrome) browser = `Chrome ${chrome.split(".")[0]}`;
  else if (safari) browser = `Safari ${safari}`;
  else if (/Safari\//.test(ua)) browser = "Safari";
  let os = "";
  if (/iPhone|iPad|iPod/.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/.test(ua)) os = "macOS";
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/Android/.test(ua)) os = "Android";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Linux/.test(ua)) os = "Linux";
  return os ? `${browser} on ${os}` : browser;
}

// ---- build ------------------------------------------------------------------------

export function buildProblemReport(input: ProblemReportInput): BuildResult {
  const description = input.description.trim();
  if (!description) return { ok: false, message: EMPTY_DESCRIPTION_MESSAGE };
  const names = input.redactNames;
  const clean = (s: string) => redactText(s, names);

  const log = input.diagnostics.length
    ? input.diagnostics
        .map((d) => {
          const ctx = redactContext(d.context ?? {});
          const ctxText = ctx && typeof ctx === "object" && Object.keys(ctx).length ? ` ${JSON.stringify(ctx)}` : "";
          return `- ${String(d.at)} ${d.code}${ctxText}`;
        })
        .join("\n")
    : "- (empty)";

  const text = [
    "## What happened",
    clean(description),
    "",
    "## Details",
    `- App version: ${clean(input.version || "unknown")}`,
    `- Browser: ${clean(describeBrowser(input.userAgent))}`,
    "",
    "## Diagnostics log (keys, tokens, email addresses and names removed)",
    clean(log),
  ].join("\n");

  const firstLine = clean(description).split("\n")[0].trim();
  const title = `Problem report: ${firstLine.length > 60 ? `${firstLine.slice(0, 57).trimEnd()}...` : firstLine}`;
  return { ok: true, report: { id: crypto.randomUUID(), title, text } };
}

// ---- links ------------------------------------------------------------------------

export interface ReportLinks {
  issueUrl: string;
  /** True when the link holds a shortened report; Copy always has the whole text. */
  truncated: boolean;
  copyText: string;
}

function issueUrl(title: string, body: string): string {
  return `${ISSUE_NEW_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

function safeSlice(s: string, n: number): string {
  let cut = s.slice(0, n);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1); // never split a surrogate pair
  return cut;
}

export function reportLinks(report: ProblemReport): ReportLinks {
  const full = issueUrl(report.title, report.text);
  if (full.length <= ISSUE_LINK_MAX_CHARS) return { issueUrl: full, truncated: false, copyText: report.text };
  let lo = 0;
  let hi = report.text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (issueUrl(report.title, safeSlice(report.text, mid) + SHORTENED_NOTE).length <= ISSUE_LINK_MAX_CHARS) lo = mid;
    else hi = mid - 1;
  }
  return { issueUrl: issueUrl(report.title, safeSlice(report.text, lo) + SHORTENED_NOTE), truncated: true, copyText: report.text };
}

// ---- save (local only) ------------------------------------------------------------------

export interface SavedReport {
  id: string;
  text: string;
  via: "issue" | "copy";
  createdAtMs: number;
}

/** Keep the reviewed report on this device; one audit row (no report text) via the action wrapper. */
export async function saveProblemReport(
  db: Db,
  ctx: ActionContext,
  report: ProblemReport,
  opts: { via: "issue" | "copy" },
): Promise<ActionResult<{ id: string }>> {
  return runAction(db, ctx, {
    name: "help.report.save",
    idempotencyId: `help.report.save:${report.id}`,
    input: { via: opts.via },
    subject: report.id,
    validate: () => (report.text.trim() ? true : EMPTY_DESCRIPTION_MESSAGE),
    run: async (tx) => {
      const value: SavedReport = { id: report.id, text: report.text, via: opts.via, createdAtMs: nowMs() };
      await tx.query("insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do nothing", [
        STORE_PREFIX + report.id,
        JSON.stringify(value),
      ]);
      return { id: report.id };
    },
  });
}

export async function listProblemReports(db: Db): Promise<SavedReport[]> {
  const r = await db.query<{ value: SavedReport | string }>(
    "select value from settings_local where name like $1 order by updated_at, name",
    [`${STORE_PREFIX}%`],
  );
  return r.rows.map((row) => (typeof row.value === "string" ? (JSON.parse(row.value) as SavedReport) : row.value));
}

/** Tables that hold prospect or company names (people from BP-05a, accounts from BP-06). */
const NAME_SOURCES: { table: string; column: string }[] = [
  { table: "people", column: "name" },
  { table: "accounts", column: "name" },
];

/**
 * Every prospect and company name on this device, so a report can strip them (SEC-52, DB-92).
 * Tables that don't exist yet (earlier prompts) are skipped; a read error gives no names
 * rather than blocking the report.
 */
export async function knownProspectNames(db: Pick<Db, "query">, limit = 5000): Promise<string[]> {
  const out = new Set<string>();
  for (const s of NAME_SOURCES) {
    try {
      const has = await db.query<{ ok: boolean }>(
        "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2) as ok",
        [s.table, s.column],
      );
      if (!has.rows[0]?.ok) continue;
      const r = await db.query<{ n: string | null }>(`select distinct ${s.column} as n from ${s.table} where ${s.column} is not null limit ${Math.max(1, Math.floor(limit))}`);
      for (const row of r.rows) if (row.n && row.n.trim().length >= 2) out.add(row.n.trim());
    } catch {
      continue;
    }
  }
  return [...out];
}
