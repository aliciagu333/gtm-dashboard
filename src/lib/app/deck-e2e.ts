/**
 * Review-deck e2e fixtures (client-only, BP-08). Runs only when Playwright set window.__GTM_E2E__
 * (never in normal use). `seedDeck: { drafts: N }` makes N accounts waiting for the Owner, each with
 * a ready one-email sequence whose body carries the full footer (BP-07's ready guard). The
 * account status is fixture state, written with triggers off for this write only (as the accounts
 * fixture does, D169). Fixed idempotency ids make a reload a no-op.
 */
import type { Db } from "@/lib/db/open";
import { runAction } from "@/lib/db/action";
import { renderFooter } from "@/lib/compliance/footer";
import { UNSUBSCRIBE_TEMPLATE } from "@/lib/drafts/actions";
import { E2E_LEGAL } from "./drafts-e2e";

export interface DeckSeed {
  drafts?: number;
}

/**
 * `opts` (BP-28's seed): a separate set of deck accounts (`key` names them and their idempotency
 * id) whose draft i was written under `configVersions[i]` (message_bodies.config_version).
 */
export async function seedDeckForE2E(db: Db, ws: string, seed: DeckSeed, opts: { key?: string; configVersions?: Array<number | null> } = {}): Promise<void> {
  const n = Math.max(0, Math.min(40, seed.drafts ?? 0));
  if (n === 0) return;
  const key = opts.key ?? "deck";
  const footer = renderFooter(E2E_LEGAL, { name: "Lane Founder", company: E2E_LEGAL.legal_entity, unsubscribeUrl: UNSUBSCRIBE_TEMPLATE });
  await runAction(db, { role: "owner", ws, actorId: null }, {
    name: "e2e.seed.deck",
    idempotencyId: `e2e-${key}:${ws}:${n}`,
    run: async (tx) => {
      await tx.query(
        `insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, sender_name, retention_months)
         values ($1, $2, $3, $4, 'Lane Founder', $5) on conflict (workspace_id) do nothing`,
        [ws, E2E_LEGAL.legal_entity, E2E_LEGAL.postal_address, E2E_LEGAL.privacy_url, E2E_LEGAL.retention_months],
      );
      for (let i = 0; i < n; i++) {
        const domain = `${key}${i + 1}.example`;
        const name = key === "deck" ? `Deck Co ${i + 1}` : `${key[0].toUpperCase()}${key.slice(1)} Co ${i + 1}`;
        const acc = (
          await tx.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name, tier) values ($1, $2, $3, $4) returning id", [
            ws,
            domain,
            name,
            ["A", "B", "C"][i % 3],
          ])
        ).rows[0].id;
        await tx.query("set local session_replication_role = replica");
        await tx.query("update accounts set status = 'awaiting_owner' where id = $1", [acc]);
        await tx.query("set local session_replication_role = origin");
        const person = (
          await tx.query<{ id: string }>(
            "insert into people (workspace_id, account_id, name, title, email, email_status) values ($1, $2, 'Dana Reyes', 'Head of Support', $3, 'valid') returning id",
            [ws, acc, `dana@${domain}`],
          )
        ).rows[0].id;
        const seq = (await tx.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'draft') returning id", [ws, acc])).rows[0].id;
        const step = (
          await tx.query<{ id: string }>(
            "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, 1, 0, 'email', 'draft', $4) returning id",
            [ws, seq, person, `e2e-deck-${seq}`],
          )
        ).rows[0].id;
        const body = ["Hi Dana,", `I saw ${name} is growing its support team. Worth 15 minutes next week?`, "Best,\nLane", footer].join("\n\n");
        await tx.query(
          "insert into message_bodies (workspace_id, step_id, subject, body, author, claim_ids, config_version) values ($1, $2, 'support onboarding', $3, 'agent', '{}', $4)",
          [ws, step, body, opts.configVersions?.[i] ?? null],
        );
        await tx.query("update sequence_steps set status = 'ready' where id = $1", [step]);
        await tx.query("update sequences set status = 'ready' where id = $1", [seq]);
        // BP-25 (D583): the card answers What argues against, or approval is refused.
        await tx.query(
          "insert into account_hypotheses (workspace_id, account_id, sentence, against_none_found, against_none_note) values ($1, $2, $3, true, 'Checked reviews and forums: nothing argues against.')",
          [ws, acc, `${name} is growing its support team.`],
        );
      }
      return null;
    },
  });
}
