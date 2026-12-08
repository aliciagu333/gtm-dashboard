/**
 * Reply e2e fixtures (client-only, BP-15). Runs only when Playwright set window.__GTM_E2E__
 * (never in normal use). Seeds each reply the way BP-03e's check stores it (a replies row and its
 * untrusted body, on an account and person), optionally our step 1 to the first person (needs
 * BP-07's tables), and turns "Sort replies with AI" on through the real action. The in-browser
 * fake Anthropic answers triage with each seed's intent and the drafter with its draft (a
 * different draft for any other intent, so a re-label visibly rewrites it). Every write has a
 * fixed idempotency id, so a reload is a no-op.
 */
import type { Db } from "@/lib/db/open";
import type { Transport } from "@/lib/ai/client";
import { setAiSorting } from "@/lib/replies/actions";
import { hasTable } from "@/lib/replies/store";

export interface SeedReply {
  person: string;
  company: string;
  email: string;
  text: string;
  intent?: string;
  draft?: string;
  minutesAgo?: number;
  auto?: boolean;
}

export interface ReplySeedConfig {
  seedReplies?: SeedReply[];
  aiSorting?: boolean;
  seedThread?: boolean;
}

export const E2E_STEP1_BODY =
  "Hi Dana,\n\nSaw you're hiring two support leads. Teams like yours cut onboarding time with a short checklist. Interested?\n\nAvery";

export async function seedRepliesForE2E(db: Db, ws: string, cfg: ReplySeedConfig, nowMs: number): Promise<void> {
  if (cfg.aiSorting) await setAiSorting(db, { role: "owner", ws, actorId: null }, { on: true, noticeSeen: true });
  const seeds = cfg.seedReplies ?? [];
  const steps = cfg.seedThread && (await hasTable(db, "sequence_steps")) && (await hasTable(db, "message_bodies"));
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const domain = s.email.split("@")[1].toLowerCase();
    await db.writeOnce(`e2e-seed-reply:${ws}:${s.email}`, async (tx) => {
      const acc = (
        await tx.query<{ id: string }>(
          "insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) on conflict (workspace_id, domain_norm) do update set name = excluded.name returning id",
          [ws, domain, s.company],
        )
      ).rows[0].id;
      const person = (
        await tx.query<{ id: string }>("insert into people (workspace_id, account_id, name, email, email_status) values ($1, $2, $3, $4, 'valid') returning id", [ws, acc, s.person, s.email])
      ).rows[0].id;
      const receivedAt = nowMs - (s.minutesAgo ?? 0) * 60_000;
      let stepId: string | null = null;
      if (steps && i === 0) {
        const seq = (await tx.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'active') returning id", [ws, acc])).rows[0].id;
        stepId = (
          await tx.query<{ id: string }>(
            "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, sent_at, idempotency_key) values ($1, $2, $3, 1, 0, 'email', 'sent', to_timestamp($4::double precision / 1000), $5) returning id",
            [ws, seq, person, receivedAt - 3 * 86_400_000, `e2e-step1:${person}`],
          )
        ).rows[0].id;
        await tx.query("insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, 'Support onboarding at your team', $3, 'agent')", [ws, stepId, E2E_STEP1_BODY]);
      }
      const reply = (
        await tx.query<{ id: string }>(
          `insert into replies (workspace_id, person_id, account_id, step_id, provider_message_id, thread_id, from_address, received_at, is_auto_reply, source)
           values ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8::double precision / 1000), $9, 'gmail_check') returning id`,
          [ws, person, acc, stepId, `e2e-gm-${i}`, `e2e-thread-${i}`, s.email, receivedAt, s.auto ?? false],
        )
      ).rows[0].id;
      await tx.query("insert into reply_bodies (reply_id, workspace_id, subject, body_text) values ($1, $2, 'Re: Support onboarding at your team', $3)", [reply, ws, s.text]);
    });
  }
}

/** The fake Anthropic for seeded replies: triage answers the seed's intent, the drafter its draft. */
export function fakeRepliesTransport(seeds: SeedReply[]): Transport {
  let current: SeedReply | null = null;
  return async ({ body }) => {
    const model = String(body.model ?? "");
    const text = JSON.stringify(body.messages ?? []);
    let answer: string;
    if (model.includes("haiku")) {
      current = seeds.find((s) => text.includes(JSON.stringify(s.text).slice(1, 40))) ?? null;
      answer = JSON.stringify({ intent: current?.intent ?? "unsure", return_date: null, referred_name: null, question_summary: null, injection_suspected: false });
    } else if (model.includes("sonnet")) {
      const intent = /\\"intent\\":\\"([a-z_]+)\\"/.exec(text)?.[1] ?? "";
      const own = current && current.intent === intent && current.draft;
      answer = JSON.stringify({
        decision: own ? "Suggest a call Thursday or Friday" : `Answer: ${intent.replace(/_/g, " ")}`,
        draft_body: own ? current!.draft : `Hi,\n\nThanks for your note. A short answer about ${intent.replace(/_/g, " ")} follows.\n\nAvery`,
        claim_ids: [],
        proposed_action: "answer",
      });
    } else {
      answer = JSON.stringify({ checks: [{ failure_mode: "unsupported_claim", verdict: "pass", line: "", fix_hint: "" }] });
    }
    return {
      status: 200,
      headers: {},
      body: { id: "msg_e2e", type: "message", role: "assistant", model, content: [{ type: "text", text: answer }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 10 } },
    };
  };
}
