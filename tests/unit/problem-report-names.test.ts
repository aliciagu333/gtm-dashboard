// BP-09b review fix (D428): a problem report strips every prospect and company name stored on the
// device, not only the names the caller hands in (SEC-52, DB-92). The people/accounts tables
// arrive with BP-05a/BP-06; here they are created minimally to stand in for them.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { knownProspectNames, buildProblemReport } from "@/lib/ops/problem-report";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("knownProspectNames", () => {
  it("is empty before the people and accounts tables exist", async () => {
    db = await openMemoryDb();
    expect(await knownProspectNames(db)).toEqual([]);
  });

  it("reads people and account names and the report strips them", async () => {
    db = await openMemoryDb();
    await db.raw.exec("create table people (id serial primary key, name text); create table accounts (id serial primary key, name text);");
    await db.raw.exec("insert into people (name) values ('Dana Reyes'), (null), ('X'); insert into accounts (name) values ('Acme Robotics');");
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
