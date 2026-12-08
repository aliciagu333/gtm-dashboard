/**
 * The one draft-input query (contract CT-W/draft-input, home BP-06). BP-07's writer reads only
 * this: the account's newest Why them and Why now cards, each still usable by
 * draftInputCards (fresh, not flagged Wrong, no injection_suspected source, source still there),
 * plus the hypothesis's proof at its permission level. An account without both is never drafted.
 */
import type { PgClient } from "../db/client";
import type { DraftCard, DraftInput, DraftInputReader } from "../contracts/draft-input";
import type { ProofPermission } from "../contracts/enums";
import { draftInputCards, type EvidenceCardView } from "../evidence/cards";
import { proofPolicy } from "./proof-policy";

type Reader = Pick<PgClient, "query">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toCard(c: EvidenceCardView): DraftCard {
  return {
    cardId: c.cardId,
    claim: c.claim,
    quote: c.quote,
    sourceUrl: c.url,
    fetchedAt: c.publishedAt ?? "",
    strength: "some",
  };
}

export function createDraftInputReader(db: Reader): DraftInputReader {
  return {
    async forAccount(ws, accountId) {
      if (!UUID.test(ws) || !UUID.test(accountId)) return null;
      const h = (
        await db.query<{ why_them_claim: string | null; why_now_claim: string | null; why_you_proof: string | null }>(
          `select h.why_them_claim, h.why_now_claim, h.why_you_proof
             from account_hypotheses h join accounts a on a.id = h.account_id and a.workspace_id = h.workspace_id
            where h.workspace_id::text = $1 and h.account_id::text = $2
            order by h.created_at desc limit 1`,
          [ws, accountId],
        )
      ).rows[0];
      if (!h?.why_them_claim || !h.why_now_claim) return null;
      const cards = await draftInputCards(db, ws, accountId);
      const whyThem = cards.filter((c) => c.cardId === h.why_them_claim && c.url.startsWith("https://") && c.quote !== "").map(toCard);
      const whyNow = cards.filter((c) => c.cardId === h.why_now_claim && c.url.startsWith("https://") && c.quote !== "").map(toCard);
      if (whyThem.length === 0 || whyNow.length === 0) return null;
      const proof: DraftInput["proof"] = [];
      if (h.why_you_proof) {
        const p = (
          await db.query<{ id: string; permission: ProofPermission; customer_name: string | null; outcome_metric: string | null; quote: string | null }>(
            "select id, permission, customer_name, outcome_metric, quote from proof_items where id = $1 and workspace_id::text = $2",
            [h.why_you_proof, ws],
          )
        ).rows[0];
        if (p && proofPolicy.allows(p.permission, "metric") && p.outcome_metric) {
          const named = proofPolicy.allows(p.permission, "name") && p.customer_name;
          proof.push({ proofId: p.id, permission: p.permission, text: named ? `${p.customer_name}: ${p.outcome_metric}` : p.outcome_metric });
        }
      }
      return { accountId, whyThem, whyNow, proof };
    },
  };
}
