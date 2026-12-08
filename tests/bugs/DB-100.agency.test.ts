// DB-100 (re-test at BP-33): an export reads only the open workspace; a canary row of another
// workspace in the same database never appears, nor the AI key or a token.
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { ownerCtx, wsOf } from "../support/later";
import { exportAgencyWorkspace as exportWorkspace } from "@/lib/agency/workspaces";

describe("DB-100 exports are per workspace", () => {
  it("another workspace's canary account is not in the export", async () => {
    const db = await openMemoryDb();
    try {
      const ws = await wsOf(db);
      const other = (await db.query<{ id: string }>("insert into workspaces (name) values ('Other client') returning id")).rows[0].id;
      await db.query("insert into accounts (workspace_id, domain_norm, name, status) values ($1, 'mine.example', 'mine.example', 'universe'), ($2, 'other-canary.example', 'other-canary.example', 'universe')", [ws, other]);
      const out = JSON.stringify(await exportWorkspace(db, ownerCtx(ws)));
      expect(out).toContain("mine.example");
      expect(out).not.toContain("other-canary.example");
      expect(out).not.toMatch(/sk-ant|ya29\./);
    } finally {
      await db.close();
    }
  });
});
