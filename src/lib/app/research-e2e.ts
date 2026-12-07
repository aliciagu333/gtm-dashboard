/**
 * Research e2e fixtures and the criteria fixture (client-only, BP-05a). Runs only when
 * Playwright set window.__GTM_E2E__ (never in normal use), after seedStageForE2E set the stage.
 *  - seedAccount: one researched account (acme.example) with its 10 criterion checks: criteria
 *    1–6 met, each with a sourced card dated inside its window, the rest unknown, the way
 *    tests/support/research-engine.ts seeds them.
 *  - seedDedupe: an open "Same company?" (two "Acme"s on different websites) or "Same person?"
 *    (two "Dana Lee"s at one company) question, raised by the REAL actions.
 * Every write goes through the action wrapper with a fixed idempotency id, so a reload is a no-op.
 * The criteria view and override back the CRIT.override gallery fixture until BP-06's account page.
 */
import type { Db } from "@/lib/db/open";
import type { E2EConfig } from "./fakes-bridge";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { upsertAccount, addPerson } from "@/lib/research/accounts";
import { activeCriteria, fitOf, overrideCriterion } from "@/lib/research/rubric";
import type { CriterionState } from "@/lib/research/schemas";

const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
const MET = 6;

async function accountId(db: Db, ws: string, domain: string): Promise<string | null> {
  const r = await db.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = $2", [ws, domain]);
  return r.rows[0]?.id ?? null;
}

export async function seedResearchForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  const ctx = ownerCtx(ws);
  if (cfg.seedAccount) {
    await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: `e2e-seed-acme:${ws}` });
    const id = await accountId(db, ws, "acme.example");
    if (id) {
      await runAction(db, ctx, {
        name: "e2e.seed.checks",
        idempotencyId: `e2e-seed-checks:${ws}`,
        subject: id,
        run: async (tx) => {
          const crit = await activeCriteria(tx, ws);
          for (const c of crit) {
            let claim: string | null = null;
            let date: string | null = null;
            if (c.position <= MET) {
              const quote = `criterion ${c.position} evidence for acme.example stated plainly here`;
              const s = await tx.query<{ id: string; published_at: string }>(
                `insert into sources (workspace_id, url, host, kind, provenance, outcome, media_type, snapshot_text, content_hash,
                                      size_bytes, lang, truncated, fetched_at, published_at)
                 values ($1, $2, 'acme.example', 'web_page', 'search', 'ok', 'text/plain', $3, $4, 80, 'en', false, now(),
                         now() - make_interval(days => least(5, $5::int / 2)))
                 returning id, published_at::text`,
                [ws, `https://acme.example/evidence/${c.position}`, `On this page: ${quote}. More text follows.`, `sha256-e2e-acme-${c.position}`, c.freshnessDays],
              );
              const start = "On this page: ".length;
              const e = await tx.query<{ id: string }>(
                `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, stated_or_inferred, excerpt_found,
                                              source_id, quote_start, quote_end, checked_at)
                 values ($1, 'acme.example', 'company_name', $2, $3, 'stated', true, $4, $5, $6, now()) returning id`,
                [ws, `Acme meets criterion ${c.position}.`, quote, s.rows[0].id, start, start + quote.length],
              );
              claim = e.rows[0].id;
              date = s.rows[0].published_at;
            }
            await tx.query(
              `insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at)
               values ($1, $2, $3, $4, $5, $6, now()) on conflict (account_id, criterion_id) do nothing`,
              [ws, id, c.id, claim ? "met" : "unknown", claim, date],
            );
          }
          await tx.query("update accounts set researched_at = now() where id = $1 and researched_at is null", [id]);
          return null;
        },
      });
    }
  }
  if (cfg.seedDedupe === "company") {
    await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: `e2e-dedupe-a:${ws}` });
    await upsertAccount(db, ctx, { domain: "acme-group.example", name: "Acme", idempotencyId: `e2e-dedupe-b:${ws}` });
  } else if (cfg.seedDedupe === "person") {
    await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: `e2e-dedupe-a:${ws}` });
    const id = await accountId(db, ws, "acme.example");
    if (id) {
      await addPerson(db, ctx, { accountId: id, name: "Dana Lee", email: "dana@acme.example", idempotencyId: `e2e-dedupe-p1:${ws}` });
      await addPerson(db, ctx, { accountId: id, name: "Dana Lee", email: "dana.lee@acme.example", idempotencyId: `e2e-dedupe-p2:${ws}` });
    }
  }
}

// --- criteria (the CRIT.override gallery fixture) ---------------------------------------------

export interface CriterionRow {
  position: number;
  label: string;
  required: boolean;
  state: CriterionState;
  overridden: boolean;
  note: string | null;
}

export interface CriteriaView {
  accountId: string;
  accountName: string;
  fit: string;
  criteria: CriterionRow[];
}

/** The first researched account and its checks on the active rubric. */
export async function loadCriteriaView(db: Db, ws: string): Promise<CriteriaView | null> {
  const a = await db.query<{ id: string; name: string }>(
    "select id, name from accounts where workspace_id = $1 and researched_at is not null order by created_at limit 1",
    [ws],
  );
  const acct = a.rows[0];
  if (!acct) return null;
  const crit = await activeCriteria(db, ws);
  const checks = await db.query<{ criterion_id: string; state: CriterionState; override_note: string | null; override_at: string | null }>(
    "select criterion_id, state, override_note, override_at::text from criterion_checks where account_id = $1",
    [acct.id],
  );
  const byId = new Map(checks.rows.map((c) => [c.criterion_id, c]));
  return {
    accountId: acct.id,
    accountName: acct.name,
    fit: (await fitOf(db, acct.id)).label,
    criteria: crit.map((c) => {
      const k = byId.get(c.id);
      return {
        position: c.position,
        label: c.label,
        required: c.required,
        state: k?.state ?? "unknown",
        overridden: !!k?.override_at,
        note: k?.override_note ?? null,
      };
    }),
  };
}

export function saveOverride(
  db: Db,
  ws: string,
  input: { accountId: string; position: number; state: CriterionState; note: string },
): Promise<ActionResult<{ tier: string }>> {
  return overrideCriterion(db, ownerCtx(ws), { ...input, idempotencyId: `override:${crypto.randomUUID()}` });
}

/**
 * The gallery's criteria fixture (e2e only): opens the browser database the way the app does,
 * brings it to the configured state through the real actions and reads the criteria. Loaded on
 * demand, only when Playwright asked for a researched account.
 */
export async function openCriteriaFixture(cfg: E2EConfig): Promise<{ db: Db; ws: string; view: CriteriaView | null }> {
  const [{ initBrowserDb }, { exposeTestDb }, sv] = await Promise.all([
    import("./browser-db"),
    import("./cost-view"),
    import("./stage-view"),
  ]);
  const db = await initBrowserDb({ e2e: true });
  exposeTestDb(db);
  const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  await sv.seedStageForE2E(db, ws, cfg);
  await seedResearchForE2E(db, ws, cfg);
  return { db, ws, view: await loadCriteriaView(db, ws) };
}
