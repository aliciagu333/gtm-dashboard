// CT-W/draft-input (D203): BP-06's draft-input query (src/lib/research/draft-input.ts) passes the
// same conformance suite as the fake. Each suite account is a real researched account whose
// newest hypothesis points at its criterion cards (Why them = position 1, Why now = position 7
// for a seed-stage workspace); an account the suite gives no Why now gets a hypothesis without one.
import { createDraftInputReader } from "@/lib/research/draft-input";
import type { DraftInputReader } from "@/lib/contracts/draft-input";
import { draftInputConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";
import { researchedAccount, WHY_ROWS } from "../../support/account-page";
import type { ActionContext } from "@/lib/db/action";

draftInputConformance("real draft-input query (BP-06)", async (byAccount) => {
  const db = await openMemoryDb();
  const real = createDraftInputReader(db);
  let ctx: ActionContext | undefined;
  const ids = new Map<string, string>();
  for (const [acc, d] of Object.entries(byAccount)) {
    const s = await researchedAccount(db, "seed", { domain: `${acc.replace(/_/g, "-")}.example`, name: acc, ctx });
    ctx = s.ctx;
    ids.set(acc, s.accountId);
    await db.raw.query(
      "insert into account_hypotheses (workspace_id, account_id, sentence, why_them_claim, why_now_claim) values ($1, $2, 'They close by hand', $3, $4)",
      [s.ctx.ws, s.accountId, s.claims[WHY_ROWS.seed.whyThem[0]], d.whyNow.length > 0 ? s.claims[WHY_ROWS.seed.whyNow] : null],
    );
  }
  const reader: DraftInputReader = {
    async forAccount(_ws, accountId) {
      const id = ids.get(accountId);
      if (!id || !ctx) return null;
      const r = await real.forAccount(ctx.ws, id);
      return r ? { ...r, accountId } : null;
    },
  };
  return reader;
});
