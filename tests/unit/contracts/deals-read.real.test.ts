// CT-W/deals-read (D203): BP-17's real reader (src/lib/pipeline/deals.ts) passes the same
// conformance suite as the fake. The suite's workspace, account and deal names are mapped to real
// rows in a fresh in-memory database and back.
import { createDealsReader } from "@/lib/pipeline/deals";
import { dealsConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";

dealsConformance("real reader (BP-17)", async (rows) => {
  const db = await openMemoryDb();
  const wsIds = new Map<string, string>();
  const accIds = new Map<string, string>();
  const nameOf = new Map<string, string>();
  const wsFor = async (w: string) => {
    if (!wsIds.has(w)) wsIds.set(w, (await db.raw.query<{ id: string }>("insert into workspaces (name) values ($1) returning id", [w])).rows[0].id);
    return wsIds.get(w)!;
  };
  for (const r of rows) {
    const ws = await wsFor(r.ws);
    const key = `${r.ws}:${r.accountId}`;
    if (!accIds.has(key)) {
      accIds.set(key, (await db.raw.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, 'Acme') returning id", [ws, `${r.ws.replace(/_/g, "")}.example.com`])).rows[0].id);
    }
    const d = await db.raw.query<{ id: string }>(
      // A closed deal keeps its reason in the database (v58, D532); the contract row carries only lost_reason.
      "insert into deals (workspace_id, account_id, stage, close_date, close_date_changes, lost_reason, close_reason) values ($1, $2, $3, $4::date, $5, $6, case when $3 in ('won','lost') then coalesce($6, 'other') end) returning id",
      [ws, accIds.get(key), r.stage, r.closeDate, r.closeDateChanges, r.lostReason],
    );
    nameOf.set(d.rows[0].id, r.dealId);
  }
  const real = createDealsReader(db);
  const back = <T extends { dealId: string; accountId: string }>(d: T): T => ({
    ...d,
    dealId: nameOf.get(d.dealId) ?? d.dealId,
    accountId: [...accIds.entries()].find(([, v]) => v === d.accountId)?.[0].split(":")[1] ?? d.accountId,
  });
  return {
    open: async (w) => (await real.open(await wsFor(w))).map(back),
    forAccount: async (w, a) => (await real.forAccount(await wsFor(w), accIds.get(`${w}:${a}`) ?? "00000000-0000-0000-0000-000000000000")).map(back),
  };
});
