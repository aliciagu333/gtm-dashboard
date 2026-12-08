// UI-67 (BP-23 home): CSV export formula injection. An account named =1+1 is exported as '=1+1.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { FRESH, memorySink, readZip } from "../support/data-rights";
import { seedSequence } from "../support/approval";
import { exportWorkspace } from "@/lib/rights/export";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-67 the workspace export neutralizes formula cells", () => {
  it("an account named =1+1 exports as '=1+1", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-67 "Given an account named `=1+1`, when exported, then the cell text is `'=1+1`"
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await db.query("update accounts set name = '=1+1' where id = $1", [s.accountId]);
    const sink = memorySink();
    await exportWorkspace(db, { ws: s.ws, signIn: FRESH, mode: "stream", sink });
    const csv = readZip(sink.bytes()).get("accounts.csv")!;
    expect(csv).toContain(`"'=1+1"`);
    expect(csv).not.toMatch(/(^|,)"=1\+1"/m);
  });
});
