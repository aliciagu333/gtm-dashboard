// CT-W/events-append (D203): BP-06's real learning log (src/lib/learning/events.ts) passes the same
// conformance suite as the fake. The suite names workspaces and accounts by short ids; here each
// one is a real seeded row, so the foreign keys and the append-only trigger are the real ones.
import { createEventLog } from "@/lib/learning/events";
import type { EventLog } from "@/lib/contracts/events";
import { eventLogConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";
import { seedWorkspace, addAccount } from "../../support/accounts";

eventLogConformance("real events table (BP-06)", async () => {
  const db = await openMemoryDb();
  const real = createEventLog(db);
  // The app's database holds one workspace (seeded with its stage and step 0); a further suite
  // workspace is a bare workspaces row. Accounts are global ids, created once in the first one.
  const home = await seedWorkspace(db, "seed");
  const wsIds = new Map<string, string>();
  const wsOf = async (ws: string): Promise<string> => {
    if (!wsIds.has(ws)) {
      if (wsIds.size === 0) wsIds.set(ws, home.ws);
      else wsIds.set(ws, (await db.raw.query<{ id: string }>("insert into workspaces (name) values ($1) returning id", [ws])).rows[0].id);
    }
    return wsIds.get(ws)!;
  };
  const ids = new Map<string, string>();
  const back = new Map<string, string>();
  const accountOf = async (acc: string | null) => {
    if (acc === null) return null;
    if (!ids.has(acc)) {
      const id = await addAccount(db, home, { domain: `${acc.replace(/_/g, "-")}.example`, name: acc });
      ids.set(acc, id);
      back.set(id, acc);
    }
    return ids.get(acc)!;
  };
  const log: EventLog = {
    async append(ws, e) {
      return real.append(await wsOf(ws), { ...e, accountId: await accountOf(e.accountId) });
    },
    async list(ws, filter) {
      const accountId = filter?.accountId ? ((await accountOf(filter.accountId)) ?? undefined) : undefined;
      const rows = await real.list(await wsOf(ws), { types: filter?.types, accountId });
      return rows.map((r) => ({ ...r, accountId: r.accountId ? (back.get(r.accountId) ?? r.accountId) : null }));
    },
  };
  return log;
});
