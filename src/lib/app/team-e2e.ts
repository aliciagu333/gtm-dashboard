/**
 * BP-32 e2e team fixture (client-only; runs only when Playwright set window.__GTM_E2E__, never in
 * normal use). `team.members` seeds an Admin, a Member and a Viewer beside the founder (the Owner);
 * `team.as` picks which of them this browser is; `team.workspaces` lists more workspaces for the
 * switcher; `firstRun` leaves "Who approves sends?" unanswered (every other e2e starts with "Me").
 * The real three-account check is the needs-alicia step (D652).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { runAction } from "@/lib/db/action";

export interface TeamE2E {
  as?: "owner" | "admin" | "member" | "viewer";
  members?: boolean;
  workspaces?: number;
}

export const E2E_TEAM_EMAILS = { admin: "admin@lane.example.com", member: "member@lane.example.com", viewer: "viewer@lane.example.com" } as const;

export async function seedTeamForE2E(
  db: Db,
  ws: string,
  cfg: { team?: TeamE2E; firstRun?: boolean; email?: string; seedAccounts?: { count: number } },
): Promise<{ ctx: ActionContext; membershipId: string | null }> {
  const ownerCtx: ActionContext = { role: "owner", ws, actorId: null };
  // Read first, so a reload of an e2e page writes nothing (UI-92, D219).
  if (!cfg.firstRun && (await db.query("select 1 from workspaces where id = $1 and approver_choice is null", [ws])).rows.length) {
    await db.query("update workspaces set approver_choice = 'me' where id = $1 and approver_choice is null", [ws]);
  }
  if (cfg.team?.members) {
    await runAction(db, ownerCtx, {
      name: "e2e.seed.team",
      idempotencyId: `e2e-seed-team:${ws}`,
      run: async (tx) => {
        await tx.query(
          "update memberships set user_id = coalesce(user_id, gen_random_uuid()), display_name = $2, invite_email = coalesce(invite_email, $2) where workspace_id = $1 and role = 'owner'",
          [ws, (cfg.email ?? "founder@example.com").toLowerCase()],
        );
        for (const [role, email] of Object.entries(E2E_TEAM_EMAILS)) {
          await tx.query(
            "insert into memberships (workspace_id, user_id, role, status, invite_email, display_name) values ($1, gen_random_uuid(), $2, 'active', $3, $3)",
            [ws, role, email],
          );
        }
        return null;
      },
    });
  }
  if (cfg.seedAccounts) {
    await runAction(db, ownerCtx, {
      name: "e2e.seed.accounts",
      idempotencyId: `e2e-seed-accounts:${ws}`,
      run: async (tx) => {
        for (let i = 1; i <= cfg.seedAccounts!.count; i++) {
          await tx.query("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) on conflict do nothing", [ws, `team-${i}.example.com`, `Team Account ${i}`]);
        }
        return null;
      },
    });
  }
  const as = cfg.team?.as ?? "owner";
  const r = await db.query<{ id: string; user_id: string | null }>(
    "select id, user_id::text from memberships where workspace_id = $1 and role = $2 and status = 'active' order by created_at limit 1",
    [ws, as],
  );
  const me = r.rows[0];
  return { ctx: { role: as, ws, actorId: me?.user_id ?? null }, membershipId: me?.id ?? null };
}
