/**
 * BP-32 / BP-33 e2e fixture for a teammate's draft queue (client-only; runs only when Playwright set
 * window.__GTM_E2E__, never in normal use). `seedDraft` adds one account with a prepared sequence
 * through the real store (saveSequence), owned by this browser's seat (`ownedByMe: true`) or not,
 * with an optional first-email body. Fixed idempotency ids make a reload a no-op. Nothing here is a
 * real person.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext } from "@/lib/db/action";
import { saveSequence } from "@/lib/drafts/store";

export interface SeedDraftE2E {
  ownedByMe?: boolean;
  body?: string;
}

export async function seedTeamDraftForE2E(db: Db, ws: string, seed: SeedDraftE2E, me: ActionContext): Promise<void> {
  const ownerCtx: ActionContext = { role: "owner", ws, actorId: null };
  const domain = "northwind.example.com";
  await runAction(db, ownerCtx, {
    name: "e2e.seed.team_draft_account",
    idempotencyId: `e2e-team-draft-account:${ws}`,
    run: async (tx) => {
      await tx.query("insert into accounts (workspace_id, domain_norm, name, status) values ($1, $2, 'Northwind', 'universe') on conflict do nothing", [ws, domain]);
      await tx.query("update accounts set owner_user_id = $3 where workspace_id = $1 and domain_norm = $2", [ws, domain, seed.ownedByMe ? (me.actorId ?? null) : null]);
      return null;
    },
  });
  const acc = (await db.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = $2", [ws, domain])).rows[0];
  if (!acc) return;
  const saved = await saveSequence(db, ownerCtx, {
    accountId: acc.id,
    idempotencyId: `e2e-team-draft:${ws}`,
    label: null,
    evidenceLevel: "some",
    skeletonId: "A",
    steps: [
      {
        personId: null,
        stepNo: 1,
        dayOffset: 0,
        channel: "email",
        subject: "support ramp time",
        body: seed.body ?? "Hi there,\n\nI saw your support team is growing. Worth a short call about how new hires ramp up?\n\nBest,\nLane",
        claimIds: [],
      },
    ],
  });
  const sequenceId = saved.ok ? saved.data?.sequenceId : null;
  if (!sequenceId) return;
  await runAction(db, ownerCtx, {
    name: "e2e.seed.team_draft_ready",
    idempotencyId: `e2e-team-draft-ready:${ws}`,
    run: async (tx) => {
      await tx.query("update sequences set status = 'ready' where id = $1 and status = 'draft'", [sequenceId]);
      return null;
    },
  });
}
