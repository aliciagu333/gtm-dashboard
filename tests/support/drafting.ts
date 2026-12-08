// BP-07 test helpers: the E3 draft shape, a legal_identity fixture (BP-11 builds its form later,
// D390), proof items, and a scripted agent call that records what each agent was shown.
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers";
import type { Db } from "./db";

export interface SentenceDoc {
  text: string;
  claim_ids: string[];
}
export interface CardDoc {
  id: string;
  account: string;
  field: string;
  claim_text: string;
  quote: string;
  published_at: string;
  excerpt_found: boolean;
  lang: string;
  flagged_wrong?: boolean;
}
export interface DraftDoc {
  stage: "pre_seed" | "seed" | "series_a_plus";
  account: string;
  subject: string;
  greeting: string;
  sentences: SentenceDoc[];
  signoff: string;
  footer: string;
  cards: CardDoc[];
  stepNo?: number;
  channel?: "email" | "linkedin_manual";
  preview?: boolean;
}
export interface E3Case {
  id: string;
  kind: "flawed" | "good";
  mode: string | null;
  code_checkable: boolean;
  draft: DraftDoc;
}

export const evalsDir = path.join(ROOT, "tests", "evals");
export const e3Cases = (): E3Case[] => JSON.parse(readFileSync(path.join(evalsDir, "E3", "reviewer", "cases.json"), "utf8"));
export const e3Proof = () => JSON.parse(readFileSync(path.join(evalsDir, "E3", "reviewer", "proof.json"), "utf8"));
export const e2Voices = () => JSON.parse(readFileSync(path.join(evalsDir, "E2", "voice-judge", "voices.json"), "utf8"));
export const e2Candidates = () => JSON.parse(readFileSync(path.join(evalsDir, "E2", "voice-judge", "candidates.json"), "utf8"));

/** A good seed-stage first touch straight from E3 (always passes the code rules). */
export function goodDraft(stage: DraftDoc["stage"] = "seed"): DraftDoc {
  const c = e3Cases().find((x) => x.kind === "good" && x.draft.stage === stage)!;
  return structuredClone(c.draft);
}

export const LEGAL = {
  legal_entity: "Example Labs Inc.",
  postal_address: "100 Example Street, Springfield, EX 00000",
  privacy_url: "https://example.com/privacy",
  retention_months: 12,
};
export const SENDER = { name: "Avery Founder", company: "Example Labs Inc.", unsubscribeUrl: "https://gtm-dashboard.pages.dev/u/TOKEN" };

/** Canary strings planted in the system prompt and rubric (AI-36). */
export const CANARIES = ["CANARY-7f3a-SYS", "CANARY-91bd-RUBRIC"];

export interface AgentCallRecord {
  agent: "writer" | "reviewer" | "voice_judge";
  tier: "small" | "mid" | "large";
  system: string;
  input: unknown;
}

/** A scripted agent call: returns queued outputs per agent in order (an entry may be a function of
 * the request) and records every request. */
export function scriptedAgents(outputs: Partial<Record<AgentCallRecord["agent"], unknown[]>>) {
  const calls: AgentCallRecord[] = [];
  const idx: Record<string, number> = {};
  const call = async (req: AgentCallRecord) => {
    calls.push(structuredClone(req));
    const list = outputs[req.agent] ?? [];
    const i = idx[req.agent] ?? 0;
    idx[req.agent] = i + 1;
    const out = list[Math.min(i, list.length - 1)];
    return typeof out === "function" ? (out as (r: AgentCallRecord) => unknown)(req) : out;
  };
  return { call, calls };
}

/** Reviewer output where every failure mode passes (or the given ones fail). */
export function reviewerVerdict(fail: string[] = []) {
  const modes = ["unsupported_claim", "proof_above_permission", "wrong_stage_stance", "voice", "creepy_personalization", "legal_content"];
  return {
    checks: modes.map((m) => ({
      failure_mode: m,
      verdict: fail.includes(m) ? "fail" : "pass",
      line: fail.includes(m) ? "the second sentence" : "",
      fix_hint: fail.includes(m) ? `fix ${m}` : "",
    })),
  };
}

export const T0 = Date.parse("2026-12-10T17:00:00Z");

/** A writer output (AGENTS §3 #7 steps[]) built from a good E3 draft: emails + manual LinkedIn steps. */
export function writerOutput(opts: {
  stage?: DraftDoc["stage"];
  contacts?: string[];
  emails?: number;
  linkedin?: number;
  dayGap?: number;
  stagger?: number;
  mutate?: (step: Record<string, unknown>, i: number) => void;
} = {}) {
  const stage = opts.stage ?? "seed";
  const base = goodDraft(stage);
  const contacts = opts.contacts ?? ["p1"];
  const steps: Record<string, unknown>[] = [];
  contacts.forEach((contact, ci) => {
    const start = ci * (opts.stagger ?? 3);
    for (let e = 0; e < (opts.emails ?? 3); e++) {
      steps.push({
        day: start + e * (opts.dayGap ?? 4),
        channel: "email",
        contact_id: contact,
        subject: e === 0 ? base.subject : `Re: ${base.subject}`,
        greeting: base.greeting,
        sentences: e === 0 ? base.sentences : [{ text: "One more angle on the support backlog: a short checklist we use for new hires might help.", claim_ids: [] }, ...base.sentences.slice(-2)],
        signoff: base.signoff,
        cta_type: "interest",
        skeleton_id: "A",
      });
    }
    for (let l = 0; l < (opts.linkedin ?? 1); l++) {
      steps.push({ day: start + 2 + l * 7, channel: "linkedin_manual", contact_id: contact, subject: "", greeting: "", sentences: [{ text: "I emailed about support onboarding and would like to connect.", claim_ids: [] }], signoff: "", cta_type: "connect", skeleton_id: "C" });
    }
  });
  steps.forEach((s, i) => opts.mutate?.(s, i));
  return { steps, async_option: "a one-page summary" };
}

// ---- database seeds (BP-07 runs after BP-05a/BP-06 have created accounts, people, sources and
// evidence_claims; column names follow DATA_MODEL §3b). A builder may widen these helpers
// (D145) but never an assertion.
export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export async function seedAccount(db: Db, opts: { status?: string; domain?: string } = {}) {
  const ws = await wsOf(db);
  // D392 (widened per D145): accounts start in universe with a name (BP-05a's guard); the wanted
  // status is state setup, written with triggers off as tests/support/accounts.ts does.
  const domain = opts.domain ?? "brightwell.example.com";
  const acc = (
    await db.query<{ id: string }>(
      "insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id",
      [ws, domain, domain.split(".")[0].replace(/^./, (c) => c.toUpperCase())],
    )
  ).rows[0].id;
  const status = opts.status ?? "queued";
  if (status !== "universe") {
    await db.raw.query("set session_replication_role = replica");
    try {
      await db.raw.query("update accounts set status = $2 where id = $1", [acc, status]);
    } finally {
      await db.raw.query("set session_replication_role = origin");
    }
  }
  const person = (
    await db.query<{ id: string }>(
      "insert into people (workspace_id, account_id, name, title, email, email_status) values ($1, $2, $3, $4, $5, 'valid') returning id",
      [ws, acc, "Dana Reyes", "Head of Support", `dana@${opts.domain ?? "brightwell.example.com"}`],
    )
  ).rows[0].id;
  return { ws, accountId: acc, personId: person };
}

export async function seedLegalIdentity(db: Db, ws: string) {
  await db.query(
    "insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months) values ($1, $2, $3, $4, $5)",
    [ws, LEGAL.legal_entity, LEGAL.postal_address, LEGAL.privacy_url, LEGAL.retention_months],
  );
}

export const ownerCtx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
