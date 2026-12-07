// BP-09b review fix (D428): a problem report strips every prospect and company name stored on the
// device, not only the names the caller hands in (SEC-52, DB-92). The people and accounts tables
// come from BP-05a's migration; rows are inserted raw as state setup (D360).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { knownProspectNames, buildProblemReport } from "@/lib/ops/problem-report";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("knownProspectNames", () => {
  it("is empty when no people or accounts are stored", async () => {
    db = await openMemoryDb();
    expect(await knownProspectNames(db)).toEqual([]);
  });

  it("reads people and account names and the report strips them", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const acct = await db.raw.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, 'acme-robotics.example', 'Acme Robotics') returning id", [ws]);
    await db.raw.query("insert into people (workspace_id, account_id, name) values ($1, $2, 'Dana Reyes'), ($1, $2, 'X')", [ws, acct.rows[0].id]);
    const names = await knownProspectNames(db);
    expect(names.sort()).toEqual(["Acme Robotics", "Dana Reyes"]);
    const r = buildProblemReport({
      version: "abc1234",
      userAgent: "Mozilla/5.0 Chrome/140",
      diagnostics: [],
      description: "Dana Reyes at Acme Robotics never got the follow-up.",
      redactNames: names,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const text = JSON.stringify(r.report);
    expect(text).not.toContain("Dana Reyes");
    expect(text).not.toContain("Acme Robotics");
  });
});
