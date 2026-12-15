/**
 * E2E-only meeting fixtures (BP-17). Loaded with import() only when Playwright set
 * window.__GTM_E2E__ outside a production build. Seeds one meeting on an account that is in
 * `meeting` (sourced evidence for the kit to cite), and gives the Meetings page in-browser fakes
 * for agent 11, agent 17, QX and the one research call. Nothing here is a real person.
 */
import type { Db } from "@/lib/db/open";
import type { CallModelRequest } from "@/lib/ai/client";
import { emptyUsage, type ModelResult } from "@/lib/ai/types";
import type { Quarantine, QxFact } from "@/lib/contracts/qx";
import type { SearchResult } from "@/lib/contracts/research";
import type { MeetingsDeps } from "./meetings-view";
import type { Transport } from "@/lib/ai/client";
import { nowMs as clockNow } from "@/lib/clock";

export interface MeetingsE2EConfig {
  seedMeeting?: { stage?: "pre_seed" | "seed" | "series_a_plus"; held?: boolean; kit?: boolean | "partial" };
  /** BP-27: the fake answer Ask the kit gets (kit-extras-e2e.ts). */
  seedBp27?: { askAnswer?: "cited" | "unanswerable" };
}

const HOUR = 3_600_000;

/** One meeting (idempotent across reloads): tomorrow, or an hour ago when `held`. */
export async function seedMeetingsForE2E(db: Db, ws: string, cfg: MeetingsE2EConfig, nowMs: number): Promise<void> {
  const s = cfg.seedMeeting;
  if (!s) return;
  await db.writeOnce(`e2e.meetings.seed:${ws}`, async (tx) => {
    await tx.query("update workspaces set current_stage = $2 where id = $1", [ws, s.stage ?? "seed"]);
    const domain = "brightwell.example.com";
    const acc = (await tx.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, 'Brightwell') returning id", [ws, domain])).rows[0].id;
    const person = (await tx.query<{ id: string }>("insert into people (workspace_id, account_id, name, title, email) values ($1, $2, 'Dana Reyes', 'Head of Support', $3) returning id", [ws, acc, `dana@${domain}`])).rows[0].id;
    const src = (
      await tx.query<{ id: string }>(
        "insert into sources (workspace_id, url, host, provenance, outcome, snapshot_text, content_hash, fetched_at) values ($1, $2, $3, 'search', 'ok', 'We are doubling our support team this quarter.', 'e2e', to_timestamp($4::double precision / 1000)) returning id",
        [ws, `https://${domain}/news`, domain, nowMs],
      )
    ).rows[0].id;
    await tx.query(
      "insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred) values ($1, $2, 'Support team doubling this quarter', 'doubling our support team', $3, 'stated')",
      [ws, domain, src],
    );
    // State setup only (as the BP-16 fixtures): the account is already in `meeting`.
    await tx.query("set local session_replication_role = replica");
    await tx.query("update accounts set status = 'meeting' where id = $1", [acc]);
    await tx.query(
      `insert into meetings (workspace_id, account_id, person_id, people, starts_at, attendee_tz, booking_source, external_id, status)
       values ($1, $2, $3, array[$3]::uuid[], to_timestamp($4::double precision / 1000), 'America/New_York', 'manual', 'e2e-meeting-1', 'booked')`,
      [ws, acc, person, s.held ? nowMs - HOUR : nowMs + 26 * HOUR],
    );
    await tx.query("set local session_replication_role = default");
  });
}

function result(text: string | null): ModelResult {
  return {
    outcome: text ? "ok" : "error", text, blocks: [], stopReason: "end_turn", stopDetails: null, usage: emptyUsage(), model: "claude-opus-5-5",
    requestId: null, attempts: 1, costUsd: 0, errorCode: text ? null : "error", message: null, tokenRetries: 0, toolUseDropped: false,
  };
}

/** Fakes for agent 11 (cites the first source it was given), agent 17, QX and the research call. */
export function fakeMeetingsDeps(cfg: MeetingsE2EConfig): MeetingsDeps {
  const model = async (req: CallModelRequest): Promise<ModelResult> => {
    const content = JSON.stringify(req.messages);
    if (req.schemaName === "meeting_kit") {
      const ref = /\[([0-9a-f][0-9a-f-]{35}|news\d+)\]/.exec(content)?.[1];
      const c = (text: string) => (ref ? [{ text, refs: [ref] }] : []);
      return result(
        JSON.stringify({
          say_this: "Thanks for making the time. I saw your support team is growing fast, and I'd love to hear how new hires ramp up today.",
          sections: {
            attendees: c("Dana Reyes, Head of Support"),
            why_they_took_it: c("Their support team is doubling this quarter"),
            pains: c("New support hires take weeks to work alone"),
            talk_track: c("Open on the hiring news, then ask about ramp time"),
            questions: c("How long does a new hire take to handle tickets alone?"),
            objections: [],
            ask: c("A 30-minute working session with the support lead"),
            // BP-27 later-stage kits (MEETING_KIT_SPEC 3–9) and the enterprise pack.
            goal: c("Clear this step with a dated next step"),
            proof: c("Their support team doubled this quarter"),
            next_step: c("A dated sign-off meeting"),
            prepares: c("Questionnaire answers and the document pack"),
            security_objections: c("No SOC 2 yet: current controls and a dated plan"),
            procurement_objections: [],
            stakeholder_map: c("Dana Reyes, Head of Support (champion)"),
          },
          qualification: [{ field: "problem_with_cost", state: "known", refs: ref ? [ref] : [] }],
        }),
      );
    }
    if (req.schemaName === "outcome_prefill") {
      return result(
        JSON.stringify({ stage_reached: "discovery", next_step: "Working session with the support lead", next_step_date: "2026-12-18", ladder_rung: null, objections: ["Already use a wiki"], qualification: {}, qualified: false }),
      );
    }
    // BP-30 practice (meeting-agents.ts): the buyer and the feedback cite the first kit item.
    const kitItem = /"id":"([a-z_]+\.\d+)"/.exec(content.replace(/\\"/g, '"'))?.[1] ?? null;
    if (req.schemaName === "rehearsal_buyer") return result(JSON.stringify({ reply: "How would that work for a team our size?", kit_item_id: kitItem }));
    if (req.schemaName === "rehearsal_feedback") return result(JSON.stringify({ points: kitItem ? [{ kit_item_id: kitItem, text: "Ask about ramp time sooner." }] : [] }));
    return result(null);
  };
  const qx: Quarantine = {
    async extract(input) {
      const quote = input.text.trim().split(/\s+/).slice(0, 8).join(" ");
      const facts: QxFact[] = [{ field: "next_step", value: "Working session with the support lead", quote }];
      return { ok: true, output: { url: null, published_at: null, company_domain: null, source_type: "meeting_notes", facts, injection_suspected: false, followable_urls: [] } };
    },
  };
  const search = async (): Promise<SearchResult> => (cfg.seedMeeting?.kit === "partial" ? { status: "error", errorCode: "network" } : { status: "ok", results: [], dropped: 0 });
  const askAi = { transport: fakeAskTransport(cfg.seedBp27?.askAnswer ?? "cited"), nowMs: clockNow, sleep: async () => {} };
  return { model, qx, search, askAi };
}

/** The fake Anthropic for Ask the kit: cites the first claim id it was given, or can't answer. */
export function fakeAskTransport(mode: "cited" | "unanswerable"): Transport {
  return async (req) => {
    const id = /\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/.exec(JSON.stringify(req.body.messages))?.[1];
    const reply = mode === "cited" && id ? { answer: "About 40 people: their support team doubled this quarter.", claim_ids: [id] } : { answer: null, claim_ids: [] };
    return {
      status: 200,
      headers: { "request-id": "req_e2e_ask" },
      body: {
        id: "msg_e2e_ask", type: "message", role: "assistant", model: "claude-haiku-5-5",
        content: [{ type: "text", text: JSON.stringify(reply) }], stop_reason: "end_turn", stop_sequence: null,
        usage: { input_tokens: 400, output_tokens: 60 },
      },
    };
  };
}
