// DB-45: insert ... RETURNING works with a BEFORE trigger present and an explicit tenant column.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-45 RETURNING with a BEFORE trigger", () => {
  it("returns the inserted row when workspace_id is set explicitly by the client", async () => {
    db = await openMemoryDb();
    const ws = await db.query<{ id: string }>("select id from workspaces limit 1");
    const workspaceId = ws.rows[0].id;
    const r = await db.raw.query<{ id: string; role: string }>(
      "insert into memberships(workspace_id, user_id, role, status) values ($1, null, 'member', 'active') returning id, role",
      [workspaceId],
    );
    expect(r.rows.length).toBe(1);
    expect(r.rows[0].id).toBeTruthy();
    expect(r.rows[0].role).toBe("member");
  });
});
