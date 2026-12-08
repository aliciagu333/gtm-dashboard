// BP-06 test support (tests-ahead draft). Builds a researched account the account page reads:
// a stage (BP-04b), step 0 (BP-05a), an account with criterion checks whose cards are real
// sources + evidence claims (BP-03b tables), people (BP-05a addPerson), proof items and a
// recorded DNS-over-HTTPS transport (BP-03e) for the email verifier.
// Raw SQL here is state setup only; product code writes through its actions.
import type { Db } from "./db";
import type { ActionContext } from "../../src/lib/db/action";
import type { CompanyStage } from "../../src/lib/contracts/stage-config";
import type { DohTransport } from "../../src/lib/mail/dns";
import { addAccount, seedWorkspace } from "./accounts";
import { daysAgo, idem, insertClaim, insertSource, type CheckSpec } from "./research-engine";
import { addPerson } from "../../src/lib/research/accounts";

export { count, daysAgo, idem, wsId } from "./research-engine";
export { seedWorkspace } from "./accounts";

/** "Why them / Why now" criterion positions per stage (AGENTS §4 table). */
export const WHY_ROWS: Record<CompanyStage, { whyThem: number[]; whyNow: number }> = {
  pre_seed: { whyThem: [1, 4], whyNow: 9 },
  seed: { whyThem: [1, 6], whyNow: 7 },
  series_a_plus: { whyThem: [1, 8], whyNow: 4 },
};

export interface Researched {
  ctx: ActionContext;
  accountId: string;
  /** claim id per criterion position (met or not_met with a card). */
  claims: Record<number, string>;
  /** source id per criterion position. */
  sources: Record<number, string>;
}

/**
 * A researched account at `stage` (step 0 done): every criterion met with a fresh card, except
 * the positions in `unknown` (no card) and `stale` (card past its window).
 */
export async function researchedAccount(
  db: Db,
  stage: CompanyStage,
  opts: { domain?: string; name?: string; unknown?: number[]; stale?: number[]; ctx?: ActionContext } = {},
): Promise<Researched> {
  const ctx = opts.ctx ?? (await seedWorkspace(db, stage));
  const checks: CheckSpec[] = Array.from({ length: 10 }, (_, i) =>
    opts.unknown?.includes(i + 1) ? "unknown" : opts.stale?.includes(i + 1) ? "met_stale" : "met",
  );
  const domain = opts.domain ?? "acme.example";
  const accountId = await addAccount(db, ctx, { domain, name: opts.name ?? "Acme", checks });
  const r = await db.query<{ position: number; claim_id: string | null; source_id: string | null }>(
    `select c.position, k.claim_id, e.source_id
       from criterion_checks k join icp_criteria c on c.id = k.criterion_id
       left join evidence_claims e on e.id = k.claim_id
      where k.account_id = $1`,
    [accountId],
  );
  const claims: Record<number, string> = {};
  const sources: Record<number, string> = {};
  for (const row of r.rows) {
    if (row.claim_id) claims[Number(row.position)] = row.claim_id;
    if (row.source_id) sources[Number(row.position)] = row.source_id;
  }
  return { ctx, accountId, claims, sources };
}

/** A second, independent source backing the same criterion (evidence strength "Strong"). */
export async function addIndependentCard(db: Db, ws: string, accountId: string, position: number, domain = "acme.example"): Promise<string> {
  const src = await insertSource(db, ws, {
    url: `https://trade-press.example/${domain}/${position}`,
    published_at: daysAgo(4),
    snapshot_text: `Trade press: ${domain} confirms criterion ${position} evidence stated plainly here in public.`,
  });
  return insertClaim(db, ws, src, { subject: domain, quote: `${domain} confirms criterion ${position} evidence stated plainly here` });
}

/** A re-check of a card's URL that found the page gone (D159: latest outcome not_found / blocked). */
export async function sourceGone(db: Db, ws: string, sourceId: string, outcome: "not_found" | "blocked" = "not_found"): Promise<void> {
  const s = await db.query<{ url: string }>("select url from sources where id = $1", [sourceId]);
  await insertSource(db, ws, {
    url: s.rows[0].url,
    outcome,
    outcome_reason: `couldn't read: ${outcome}`,
    snapshot_text: null,
    content_hash: null,
    fetched_at: daysAgo(0),
  });
}

/** A person on an account through BP-05a's action, with optional raw extras (state setup). */
export async function personOn(
  db: Db,
  ctx: ActionContext,
  accountId: string,
  p: { name: string; email?: string; title?: string; status?: "unverified" | "valid" | "invalid" | "founder_confirmed"; region?: string | null },
): Promise<string> {
  const r = await addPerson(db, ctx, { accountId, name: p.name, email: p.email, idempotencyId: idem("person") });
  if (!r.ok || !r.data) throw new Error(`person ${p.name}: ${r.ok ? "no id" : r.message}`);
  const id = (r.data as { personId: string }).personId;
  await db.raw.query(
    `update people set title = coalesce($2, title), email_status = coalesce($3, email_status), region = coalesce($4, region),
            role_reason = coalesce(role_reason, 'Runs month-end close')
      where id = $1`,
    [id, p.title ?? "Head of Finance", p.status ?? null, p.region ?? null],
  );
  return id;
}

/** A proof item at a permission level (DATA_MODEL §3b proof_items). */
export async function proofItem(db: Db, ws: string, p: { customer: string; outcome: string; permission: "named" | "logo" | "anonymized" | "none"; quote?: string }): Promise<string> {
  const r = await db.raw.query<{ id: string }>(
    `insert into proof_items (workspace_id, customer_name, outcome_metric, quote, permission)
     values ($1, $2, $3, $4, $5) returning id`,
    [ws, p.customer, p.outcome, p.quote ?? null, p.permission],
  );
  return r.rows[0].id;
}

/** A DNS-over-HTTPS transport answering from a table: domain -> MX answers, or "down". */
export function dohFixture(mx: Record<string, string[] | "down">): { transport: DohTransport; calls: string[] } {
  const calls: string[] = [];
  const transport: DohTransport = async (url) => {
    calls.push(url);
    const name = new URL(url).searchParams.get("name") ?? "";
    const entry = mx[name];
    if (entry === "down") throw new Error("network down (test)");
    if (!entry || entry.length === 0) return { status: 200, body: { Status: 3 } };
    return { status: 200, body: { Status: 0, Answer: entry.map((d) => ({ name, type: 15, data: d })) } };
  };
  return { transport, calls };
}
