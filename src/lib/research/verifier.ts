/**
 * Agent 4, the criteria verifier (AGENTS §3 agent 4, WEB-32, D159, D170). For each met
 * criterion of an account: the card must still be inside its window (else "stale"), its page
 * must still resolve (else "link_dead"), the quote must be found on a NEW stored snapshot of the
 * page (the re-fetch is a new sources row; the original card keeps its own snapshot and date)
 * and a small-model judge must answer "yes" (else "mismatch"). Anything but "verified" makes the
 * criterion unknown, and the account is re-tiered before the Owner sees it.
 * Runs after agent 3 and daily on queued accounts as a BP-03a job (kind "verify").
 */
import type { Db } from "../db/open";
import type { ResearchClient, SourceReader } from "../contracts/research";
import { checkQuote } from "../compliance/quote-checker";
import { isSuppressedTarget } from "../suppression/check";
import { writeCheck } from "./rubric";
import { VerifyOutputSchema, type Tier } from "./schemas";
import { retierAccount } from "./tiers";

export type VerifyOutcome = "verified" | "mismatch" | "stale" | "link_dead";

export interface VerifierDeps {
  research: ResearchClient;
  sources: SourceReader;
  /** Raw model JSON: { answer: "yes" | "no" | "cant_tell" } (validated here, AI-08/AI-10). */
  verifyCard(input: { criterion: string; claim: string; quote: string }): Promise<unknown>;
}

interface MetRow {
  criterion_id: string;
  position: number;
  label: string;
  url: string;
  quote: string;
  claim_text: string;
  expires_at: string | Date | null;
  is_regulation: boolean;
}

export async function runVerifier(
  db: Db,
  deps: VerifierDeps,
  input: { ws: string; accountId: string; nowMs: number },
): Promise<{ results: { position: number; outcome: VerifyOutcome }[]; tier: Tier }> {
  const acct = await db.query<{ domain_norm: string }>("select domain_norm from accounts where id::text = $1 and workspace_id = $2", [input.accountId, input.ws]);
  const domain = acct.rows[0]?.domain_norm;
  if (!domain || (await isSuppressedTarget(db, { domain }))) {
    // GC-D3: a suppressed company is never fetched again; its tier is still recomputed.
    return { results: [], tier: await retierAccount(db, input.ws, input.accountId) };
  }
  const met = await db.query<MetRow>(
    `select k.criterion_id, c.position, c.label, s.url, e.quote, e.claim_text, k.expires_at, k.is_regulation
       from criterion_checks k
       join icp_criteria c on c.id = k.criterion_id
       join evidence_claims e on e.id = k.claim_id
       join sources s on s.id = e.source_id
      where k.account_id::text = $1 and k.workspace_id = $2 and k.state = 'met'
      order by c.position`,
    [input.accountId, input.ws],
  );

  const results: { position: number; outcome: VerifyOutcome }[] = [];
  for (const row of met.rows) {
    const outcome = await verifyOne(deps, row, input.nowMs);
    results.push({ position: Number(row.position), outcome });
    if (outcome !== "verified") {
      await db.writeInfra(`verify.unknown:${input.accountId}:${row.criterion_id}:${crypto.randomUUID()}`, async (tx) => {
        await writeCheck(tx, { ws: input.ws, accountId: input.accountId, criterionId: row.criterion_id, state: "unknown", claimId: null, sourceDate: null });
      });
    }
  }
  return { results, tier: await retierAccount(db, input.ws, input.accountId) };
}

async function verifyOne(deps: VerifierDeps, row: MetRow, nowMs: number): Promise<VerifyOutcome> {
  const expires = row.expires_at === null ? NaN : row.expires_at instanceof Date ? row.expires_at.getTime() : Date.parse(row.expires_at);
  if (!(expires > nowMs)) return "stale";
  const f = await deps.research.fetch(row.url);
  if (f.status !== "stored" || f.outcome !== "ok") return "link_dead";
  const view = await deps.sources.get(f.sourceId);
  if (!view || view.snapshotText === null) return "link_dead";
  // The quote checker reads the new stored snapshot, never a live page (WEB-32).
  if (!checkQuote({ quote: row.quote, snapshot: view.snapshotText, mediaType: view.mediaType }).ok) return "mismatch";
  const judged = VerifyOutputSchema.safeParse(await deps.verifyCard({ criterion: row.label, claim: row.claim_text, quote: row.quote }));
  return judged.success && judged.data.answer === "yes" ? "verified" : "mismatch";
}
