// BP-27 test seams (tests-ahead draft). Everything here that names a module of an earlier prompt
// is an assumed signature: a builder adapts these helpers to the real code (D145), never an
// assertion. Model calls go to the fake Anthropic of tests/support/ai.ts through the real
// BP-03a client (callModel), so a test can read every request body the app sent.
//
// Upstream seams used here (D606, as built):
//   BP-04b  src/lib/stage/actions.ts  pickTraction(db, ctx, { traction, idempotencyId }),
//                                     pickSalesCycle(db, ctx, { cycle, idempotencyId })
//           src/lib/stage/config.ts   readStageRules(db, ws) -> Record<key, { value, isJudgment }>
//   BP-11   not merged: a domain suppression row is written as BP-11's suppressIn writes it
//           (suppression_global, domain hash with the founder's pepper, BP-05a's hash.ts).
//   BP-18   not merged: src/lib/pipeline/board.ts loadBoard(db, ws, { nowMs }) -> deals[].flags,
//           loaded at run time; the tests that need it are in a needsProvider file (BP-18).
import type { Db } from "./db";
import type { ActionContext } from "../../src/lib/db/action";
import type { CallModelDeps } from "../../src/lib/ai/client";
import { scripted, okBody, deps } from "./ai";
import { T0, wsOf, LATER_KITS, type KitKey } from "./kit-extras-sql";
import { pickTraction, pickSalesCycle } from "../../src/lib/stage/actions";
import { domainHash } from "../../src/lib/suppression/hash";
import type { CallModelRequest } from "../../src/lib/ai/client";
import { emptyUsage, type ModelResult } from "../../src/lib/ai/types";

export * from "./kit-extras-sql";

let seq = 0;
/** A fresh idempotency id per user action (a replay of the same id is a no-op, UI-91). */
export const idem = (label = "act"): string => `${label}-bp27-${++seq}`;

export async function ownerCtx(db: Db): Promise<ActionContext> {
  return { role: "owner", ws: await wsOf(db), actorId: null };
}

/** BP-04b's sales-cycle table (prompts/BP-04b-stage-pace-defaults.md, D168). */
export const SLIP_DEFAULTS = {
  lt_1m: { slip_no_next_step_days: 4, slip_no_meeting_days: 7, slip_close_date_moves: 1 },
  "1_3m": { slip_no_next_step_days: 5, slip_no_meeting_days: 10, slip_close_date_moves: 1 },
  "3_6m": { slip_no_next_step_days: 7, slip_no_meeting_days: 14, slip_close_date_moves: 2 },
  "6m_plus": { slip_no_next_step_days: 10, slip_no_meeting_days: 21, slip_close_date_moves: 2 },
} as const;
export type SalesCycle = keyof typeof SLIP_DEFAULTS;

const TRACTION = { pre_seed: "no_customers", seed: "customers_1_30", series_a_plus: "repeatable" } as const;

/** A workspace set up the BP-04b way: stage picked, sales cycle answered (slip defaults seeded). */
export async function setUpWorkspace(db: Db, o: { stage?: keyof typeof TRACTION; cycle?: SalesCycle; step0?: boolean } = {}): Promise<ActionContext> {
  const ctx = await ownerCtx(db);
  const t = await pickTraction(db, ctx, { traction: TRACTION[o.stage ?? "seed"], idempotencyId: idem("stage") });
  if (!t.ok) throw new Error(`pickTraction: ${t.message}`);
  const c = await pickSalesCycle(db, ctx, { cycle: o.cycle ?? "3_6m", idempotencyId: idem("cycle") });
  if (!c.ok) throw new Error(`pickSalesCycle: ${c.message}`);
  // Step 0 done for the current stage (research batches need it, T row): state setup only.
  if (o.step0) {
    await db.query(
      `insert into step0_inputs (workspace_id, stage, payload, completed_at)
       select id, current_stage, '{}'::jsonb, now() from workspaces where id = $1
       on conflict (workspace_id, stage) do update set completed_at = now()`,
      [ctx.ws],
    );
  }
  return ctx;
}

/** BP-18's slip flags, recomputed from the stored deals. */
export async function slipFlagsFor(db: Db, ws: string, nowMs: number): Promise<Array<{ dealId: string; reason: string; text: string }>> {
  const name = ["board"][0];
  const board = (await import(`../../src/lib/pipeline/${name}`)) as {
    loadBoard(db: Db, ws: string, o: { nowMs: number }): Promise<{ deals: Array<{ dealId: string; flags: Array<{ reason: string; text: string }> }> }>;
  };
  const b = await board.loadBoard(db, ws, { nowMs });
  return b.deals.flatMap((d) => d.flags.map((f) => ({ dealId: d.dealId, reason: f.reason, text: f.text })));
}

/** Put a domain on the do-not-contact list through BP-11's one write path. */
export async function suppressDomain(db: Db, ws: string, domain: string): Promise<void> {
  void ws; // suppression holds in every workspace of the founder (suppression_global)
  await db.query("insert into suppression_global (email_hash, domain_hash, reason) values (null, $1, 'dnc_manual') on conflict do nothing", [
    await domainHash(db, domain),
  ]);
}

/**
 * The fake Anthropic: each queued reply is returned as one JSON text block, in order. `requests`
 * holds every request body the app sent (to prove no tools and no raw text, AI-73).
 */
export function fakeAnthropic(replies: unknown[]): { ai: CallModelDeps; requests: Array<Record<string, unknown>>; calls: () => number } {
  const requests: Array<Record<string, unknown>> = [];
  const s = scripted(replies.map((r) => ({ status: 200, body: okBody("end_turn", [{ type: "text", text: JSON.stringify(r) }], { input_tokens: 400, output_tokens: 120 }) })));
  const ai = deps(async (req) => {
    requests.push(structuredClone(req.body));
    return s.transport(req);
  }, { nowMs: () => T0 });
  return { ai, requests, calls: s.calls };
}

/**
 * BP-17's agent-call seam (tests-ahead/bp-17 `scriptedAgents` shape): queued outputs per agent,
 * every request recorded. Used for agent 11 (meeting_kit) so the later-stage kits ride BP-17's
 * buildKit; a builder may route it through the fake Anthropic instead.
 */
export function agentCall(outputs: Record<string, unknown[]>) {
  const calls: Array<{ agent: string; input: unknown; tools?: unknown }> = [];
  const idx: Record<string, number> = {};
  const call = async (req: { agent: string; input: unknown; tools?: unknown }) => {
    calls.push(structuredClone(req));
    const list = outputs[req.agent] ?? [];
    const i = idx[req.agent] ?? 0;
    idx[req.agent] = i + 1;
    return list[Math.min(i, list.length - 1)];
  };
  return { call, calls };
}

/** MEETING_KIT_SPEC stages 3–9: each stage lists Goal, Talk track, Questions, Objections, Proof, Next step, Prepares. */
export const LATER_SECTIONS = ["goal", "talk_track", "questions", "objections", "proof", "next_step", "prepares"] as const;
/** F-S6-05: the enterprise pack (security and procurement objections, stakeholder map). */
export const PACK_SECTIONS = ["security_objections", "procurement_objections", "stakeholder_map"] as const;
export const PACK_STAGES: readonly KitKey[] = ["technical_security", "procurement_legal"];

/** Agent 11 output for a later-stage kit: every fact cites `claimId`; `uncited` plants one fact with none. */
export function laterKitOutput(o: { claimId: string; stage: KitKey; empty?: string[]; uncited?: string; pack?: boolean }) {
  const cited = (text: string) => ({ text, claim_ids: [o.claimId] });
  const sections: Record<string, unknown[]> = {
    goal: [cited(`Clear the ${o.stage.replace("_", " ")} step with a dated next step`)],
    talk_track: [cited("Open on the onboarding numbers they shared")],
    questions: [cited("Who signs off, and by when?")],
    objections: [cited("Startup risk: show data export and a terminable contract")],
    proof: [cited("Support team doubled this quarter")],
    next_step: [cited("A dated sign-off meeting")],
    prepares: [cited("Questionnaire answers and the document pack")],
  };
  if (o.pack) {
    sections.security_objections = [cited("No SOC 2 yet: current controls and a dated plan")];
    sections.procurement_objections = [cited("Our paper only: prepared redlines")];
    sections.stakeholder_map = [cited("Head of Support (champion), CFO (economic buyer)")];
  }
  for (const e of o.empty ?? []) sections[e] = [];
  if (o.uncited) sections.proof.push({ text: o.uncited, claim_ids: [] });
  const words = Array.from({ length: 60 }, (_, i) => (i === 0 ? "Thanks" : "word")).join(" ");
  return { say_this: words, sections, evidence_chosen: [o.claimId], evidence_dropped: [] };
}

export const ALL_LATER: readonly KitKey[] = LATER_KITS;

/**
 * BP-17's real kit deps (D606): `agentCall`'s queued output becomes agent 11's model answer, and
 * the test's research stub becomes the one fresh research call (no news hits).
 */
export function kitDeps(call: (req: { agent: string; input: unknown; tools?: unknown }) => Promise<unknown>, research: () => Promise<unknown>) {
  const model = async (req: CallModelRequest): Promise<ModelResult> => {
    const out = await call({ agent: req.schemaName ?? "unknown", input: req.messages, tools: req.tools });
    return {
      outcome: "ok", text: JSON.stringify(out), blocks: [], stopReason: "end_turn", stopDetails: null, usage: emptyUsage(), model: "claude-opus-5-5",
      requestId: "req_test", attempts: 1, costUsd: 0, errorCode: null, message: null, tokenRetries: 0, toolUseDropped: false,
    };
  };
  const search = async () => {
    await research();
    return { status: "ok" as const, results: [], dropped: 0 };
  };
  return { model, search };
}
