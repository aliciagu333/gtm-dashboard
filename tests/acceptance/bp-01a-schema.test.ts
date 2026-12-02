import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";
import type { Db } from "../../src/lib/db/open";

let open: Db | null = null;
afterEach(async () => {
  await open?.close();
  open = null;
});

describe("BP-01a schema secret-column check (GC-G4)", () => {
  it("passes for the real schema and fails on a planted access_token column", async () => {
    // @spec: prompts/BP-01a-browser-database.md "a planted `access_token` column fails the check"
    open = await openMemoryDb();
    const clean = await schemaSecurityCheck(open.raw);
    expect(clean.ok).toBe(true);
    expect(clean.secretLike).toEqual([]);
    expect(clean.withoutTz).toEqual([]);

    await open.raw.exec("alter table settings_local add column access_token text");
    const planted = await schemaSecurityCheck(open.raw);
    expect(planted.ok).toBe(false);
    expect(planted.secretLike.some((c) => c.column === "access_token")).toBe(true);
  });
});
