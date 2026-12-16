/**
 * Draft e2e fixtures (client-only, BP-07). Runs only when Playwright set window.__GTM_E2E__
 * (never in normal use), after the BP-06 account seed ("researched" Acme with Jane Lee).
 *  - drafts "unverified": the footer identity (the legal_identity fixture until BP-11 builds its
 *    form, D390) and Acme's draft sequence through the real store (saveSequence): a first email
 *    whose opening sentence cites a real Acme card and whose second sentence states a fact with
 *    no card (so it shows "Unverified" and offers "Keep as is"), a LinkedIn step, two follow-ups.
 * Fixed idempotency ids make a reload a no-op.
 */
import type { Db } from "@/lib/db/open";
import type { E2EConfig } from "./fakes-bridge";
import { runAction, type ActionContext } from "@/lib/db/action";
import { saveSequence } from "@/lib/drafts/store";
import { encodeClaims, UNSUBSCRIBE_TEMPLATE } from "@/lib/drafts/actions";
import { renderFooter } from "@/lib/compliance/footer";
import { draftInputCards } from "@/lib/evidence/cards";

const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
export const E2E_LEGAL = {
  legal_entity: "Lane Labs Inc.",
  postal_address: "100 Example Street, Springfield, EX 00000",
  privacy_url: "https://example.com/privacy",
  retention_months: 12,
};

export async function seedDraftsForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  if (!cfg.drafts) return;
  const ctx = ownerCtx(ws);
  await runAction(db, ctx, {
    name: "e2e.seed.legal_identity",
    idempotencyId: `e2e-legal:${ws}`,
    run: async (tx) => {
      await tx.query(
        `insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months)
         values ($1, $2, $3, $4, $5) on conflict (workspace_id) do nothing`,
        [ws, E2E_LEGAL.legal_entity, E2E_LEGAL.postal_address, E2E_LEGAL.privacy_url, E2E_LEGAL.retention_months],
      );
    },
  });
  const acct = await db.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = 'acme.example'", [ws]);
  const accountId = acct.rows[0]?.id;
  if (!accountId) return;
  const person = await db.query<{ id: string }>("select id from people where account_id = $1 order by created_at limit 1", [accountId]);
  const personId = person.rows[0]?.id ?? null;
  const card = (await draftInputCards(db, ws, accountId))[0];
  const footer = renderFooter(E2E_LEGAL, { name: "Lane Founder", company: E2E_LEGAL.legal_entity, unsubscribeUrl: UNSUBSCRIBE_TEMPLATE });

  const first = [
    { text: card ? `I read that ${card.claim.replace(/[.\s]+$/, "")}.` : "I read your team page last week.", ids: card ? [card.cardId] : [] },
    { text: "Acme is hiring 2 finance analysts this quarter.", ids: [] },
    { text: "Teams like yours often lose a few days each month end to manual reconciliations, and a short checklist can win most of that back without new software.", ids: [] },
    { text: "Worth 15 minutes next week, or should I send a one-page summary instead?", ids: [] },
  ];
  const body = (sents: { text: string }[]) => ["Hi Jane,", sents.map((s) => s.text).join(" "), "Best,\nLane", footer].join("\n\n");
  const follow = [{ text: "One more angle on month end: a short checklist we use might help your team.", ids: [] }, first[3]];
  await saveSequence(db, ctx, {
    accountId,
    idempotencyId: `e2e-drafts:${ws}`,
    label: null,
    evidenceLevel: "strong",
    skeletonId: "A",
    steps: [
      { personId, stepNo: 1, dayOffset: 0, channel: "email", subject: "month-end close", body: body(first), claimIds: encodeClaims(first.map((s) => s.ids)) },
      { personId, stepNo: 2, dayOffset: 2, channel: "linkedin_manual", subject: "", body: "I emailed about month-end close and would like to connect.", claimIds: [] },
      { personId, stepNo: 3, dayOffset: 4, channel: "email", subject: "Re: month-end close", body: body(follow), claimIds: encodeClaims(follow.map((s) => s.ids)) },
      { personId, stepNo: 4, dayOffset: 9, channel: "email", subject: "Re: month-end close", body: body([first[3]]), claimIds: [] },
    ],
  });
}
