/**
 * Record and replay (BP-20, D551, AI-55). A cassette is one recorded (or hand-authored) model
 * response, keyed by sha256 of prompt version, model ID and input, and marked `live` or
 * `authored`. CI only replays them (R37). Freshness:
 *  - prompt hash or model ID no longer matching: fail "re-record", on every branch;
 *  - older than 14 days: warn; older than 90 days fails only a pull request that touches an agent;
 *    the calendar never turns main red.
 * Anything recorded is scrubbed first: API keys and real email addresses are replaced.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { sha256Text } from "./hash";
import { EVALS_DIR } from "./paths";

export const DAY_MS = 86_400_000;
export const WARN_AFTER_DAYS = 14;
export const FAIL_PR_AFTER_DAYS = 90;

export type Cassette = {
  key: string;
  promptVersion: string;
  promptHash: string;
  modelId: string;
  input: string;
  inputHash?: string;
  kind: "live" | "authored";
  recordedAt: string;
  response: { text: string };
  caseId?: string;
  run?: number;
};

export function cassetteKey({ promptVersion, modelId, input }: { promptVersion: string; modelId: string; input: string }): string {
  return sha256Text(JSON.stringify([promptVersion, modelId, input]));
}

export interface CassetteCheck {
  status: "ok" | "warn" | "fail";
  reason: string;
}

/** A cassette as read from disk: nothing in it is trusted until checked. */
export type CassetteLike = { readonly [K in keyof Cassette]?: unknown } & { readonly [k: string]: unknown };

export function checkCassette(
  c: CassetteLike,
  opts: { promptHash: string; modelId: string; nowMs: number; branch: "main" | "pr"; prTouchesAgent: boolean },
): CassetteCheck {
  if (c.kind !== "live" && c.kind !== "authored") return { status: "fail", reason: "the cassette must say whether it is live or authored" };
  if (c.promptHash !== opts.promptHash) return { status: "fail", reason: "the prompt changed since this cassette was recorded: re-record" };
  if (c.modelId !== opts.modelId) return { status: "fail", reason: "the model changed since this cassette was recorded: re-record" };
  const at = typeof c.recordedAt === "string" ? Date.parse(c.recordedAt) : NaN;
  if (!Number.isFinite(at)) return { status: "fail", reason: "the cassette has no record date: re-record" };
  const ageDays = (opts.nowMs - at) / DAY_MS;
  if (ageDays > FAIL_PR_AFTER_DAYS && opts.branch === "pr" && opts.prTouchesAgent) {
    return { status: "fail", reason: `the cassette is ${Math.floor(ageDays)} days old and this pull request changes an agent: re-record` };
  }
  if (ageDays > WARN_AFTER_DAYS) return { status: "warn", reason: `the cassette is ${Math.floor(ageDays)} days old; re-record soon` };
  return { status: "ok", reason: "fresh" };
}

const API_KEY = /\b(?:sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,})/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const RESERVED_EMAIL = /@(?:[a-z0-9-]+\.)*(?:example\.(?:com|org|net)|example|test|invalid)$/i;

/** Replaces API keys and real email addresses; addresses on reserved example domains are kept. */
export function scrubForRecord(text: string): string {
  return text.replace(API_KEY, "[redacted-key]").replace(EMAIL, (m) => (RESERVED_EMAIL.test(m) ? m : "person@redacted.example"));
}

/** Every cassette stored for a set: tests/evals/<set>/cassettes/*.json (each file one cassette or a list). */
export function loadCassettes(set: string): Cassette[] {
  const dir = path.join(EVALS_DIR, set, "cassettes");
  if (!existsSync(dir)) return [];
  const out: Cassette[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
    const raw: unknown = JSON.parse(readFileSync(path.join(dir, f), "utf8"));
    for (const c of Array.isArray(raw) ? raw : [raw]) out.push(c as Cassette);
  }
  return out;
}
