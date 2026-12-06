// D152 (owner-approved 2026-12-06): mutation coverage for the action wrapper (src/lib/db/action.ts,
// rail BR-3), now in the Stryker safety core. A recording fake client stands in for PGlite so every
// branch (role, validation, read-only, version check, audit row, typed errors) is checked quickly;
// the PGlite-backed behaviour stays covered by tests/db and the acceptance tests.
import { describe, it, expect } from "vitest";
import { runAction, type ActionContext, type ActionSpec } from "@/lib/db/action";
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { QuotaExceededError } from "@/lib/db/client";
import { QUOTA_MESSAGE } from "@/lib/db/write";

type Call = { sql: string; params: unknown[] | undefined };

function fakeDb(opts: { readOnly?: boolean; versionRows?: Array<{ v: unknown }>; claimed?: boolean } = {}) {
  const calls: Call[] = [];
  const client: PgClient = {
    async query<T>(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.startsWith("insert into idempotency_keys")) {
        return { rows: (opts.claimed === false ? [] : [{ id: String(params?.[0]) }]) as T[] } as never;
      }
      if (sql.startsWith("select version as v") || sql.startsWith("select rev as v")) {
        return { rows: (opts.versionRows ?? []) as T[] } as never;
      }
      return { rows: [] as T[] } as never;
    },
    async exec() {},
    async transaction<T>(fn: (tx: PgClient) => Promise<T>) {
      return fn(client);
    },
    async close() {},
  };
  const db = { raw: client, readOnly: opts.readOnly ?? false } as unknown as Db;
  return { db, calls };
}

const owner: ActionContext = { role: "owner", ws: "ws1", actorId: "u1" };
const spec = (over: Partial<ActionSpec<string>> = {}): ActionSpec<string> => ({
  name: "settings.set",
  idempotencyId: "idem-1",
  input: { a: 1 },
  subject: "s1",
  run: async () => "done",
  ...over,
});
const auditCall = (calls: Call[]) => calls.find((c) => c.sql.startsWith("select audit_append"));

describe("runAction role check", () => {
  it("only the Owner by default", async () => {
    const { db, calls } = fakeDb();
    const r = await runAction(db, { ...owner, role: "admin" }, spec());
    expect(r).toEqual({ ok: false, code: "forbidden", message: "You don't have permission to do that." });
    expect(calls).toHaveLength(0);
  });
  it("allowRoles widens it", async () => {
    const { db } = fakeDb();
    const r = await runAction(db, { ...owner, role: "member" }, spec({ allowRoles: ["owner", "member"] }));
    expect(r).toEqual({ ok: true, applied: true, data: "done" });
  });
});

describe("runAction validation", () => {
  it("returns the validator's own reason and runs nothing", async () => {
    const { db, calls } = fakeDb();
    let seen: unknown = null;
    const r = await runAction(db, owner, spec({ validate: (i) => ((seen = i), "Name is required.") }));
    expect(r).toEqual({ ok: false, code: "invalid", message: "Name is required." });
    expect(seen).toEqual({ a: 1 });
    expect(calls).toHaveLength(0);
  });
  it("a non-string falsy verdict gets the plain default message", async () => {
    const { db } = fakeDb();
    const r = await runAction(db, owner, spec({ validate: () => false as unknown as true }));
    expect(r).toEqual({ ok: false, code: "invalid", message: "That input isn't valid." });
  });
  it("a true verdict proceeds", async () => {
    const { db } = fakeDb();
    const r = await runAction(db, owner, spec({ validate: () => true }));
    expect(r).toEqual({ ok: true, applied: true, data: "done" });
  });
});

describe("runAction read-only browser", () => {
  it("refuses with a plain message before any write", async () => {
    const { db, calls } = fakeDb({ readOnly: true });
    const r = await runAction(db, owner, spec());
    expect(r).toEqual({
      ok: false,
      code: "read_only",
      message: "This browser is read-only until it reloads to the newest version.",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("runAction write and audit row (BR-3)", () => {
  it("claims the key, runs, and writes one audit row with actor and subject", async () => {
    const { db, calls } = fakeDb();
    let ranWith: unknown[] = [];
    const r = await runAction(db, owner, spec({ run: async (_tx, input, ctx) => ((ranWith = [input, ctx]), "done") }));
    expect(r).toEqual({ ok: true, applied: true, data: "done" });
    expect(ranWith).toEqual([{ a: 1 }, owner]);
    expect(calls[0]).toEqual({
      sql: "insert into idempotency_keys (id) values ($1) on conflict do nothing returning id",
      params: ["idem-1"],
    });
    const audits = calls.filter((c) => c.sql.startsWith("select audit_append"));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toEqual({
      sql: "select audit_append($1, $2, $3, $4, $5, $6::jsonb)",
      params: ["ws1", "user", "u1", "settings.set", "s1", "{}"],
    });
  });
  it("missing actor and subject are stored as null", async () => {
    const { db, calls } = fakeDb();
    await runAction(db, { role: "owner", ws: "ws2" }, spec({ subject: undefined }));
    expect(auditCall(calls)?.params).toEqual(["ws2", "user", null, "settings.set", null, "{}"]);
  });
  it("a replayed key is a no-op (UI-91)", async () => {
    const { db, calls } = fakeDb({ claimed: false });
    let ran = 0;
    const r = await runAction(db, owner, spec({ run: async () => (ran++, "done") }));
    expect(r).toEqual({ ok: true, applied: false, data: null });
    expect(ran).toBe(0);
    expect(auditCall(calls)).toBeUndefined();
  });
});

describe("runAction optimistic version check", () => {
  it("a matching version proceeds, reading the default version column", async () => {
    const { db, calls } = fakeDb({ versionRows: [{ v: "3" }] });
    const r = await runAction(db, owner, spec({ expectVersion: { table: "settings", id: "row1", version: 3 } }));
    expect(r).toEqual({ ok: true, applied: true, data: "done" });
    expect(calls[1]).toEqual({ sql: "select version as v from settings where id = $1", params: ["row1"] });
  });
  it("a custom column is used", async () => {
    const { db, calls } = fakeDb({ versionRows: [{ v: 2 }] });
    const r = await runAction(db, owner, spec({ expectVersion: { table: "t", id: "r", column: "rev", version: 2 } }));
    expect(r.ok).toBe(true);
    expect(calls[1].sql).toBe("select rev as v from t where id = $1");
  });
  it("a changed version is a typed conflict and nothing runs", async () => {
    const { db, calls } = fakeDb({ versionRows: [{ v: 4 }] });
    let ran = 0;
    const r = await runAction(
      db,
      owner,
      spec({ run: async () => (ran++, "x"), expectVersion: { table: "settings", id: "row1", version: 3 } }),
    );
    expect(r).toEqual({
      ok: false,
      code: "version_conflict",
      message: "This changed in another tab or on another device. Reload and try again.",
    });
    expect(ran).toBe(0);
    expect(auditCall(calls)).toBeUndefined();
  });
  it("a missing row is a conflict too", async () => {
    const { db } = fakeDb({ versionRows: [] });
    const r = await runAction(db, owner, spec({ expectVersion: { table: "settings", id: "gone", version: 1 } }));
    expect(r).toMatchObject({ ok: false, code: "version_conflict" });
  });
});

describe("runAction storage and unexpected errors", () => {
  it("a full browser storage becomes a typed quota result", async () => {
    const { db } = fakeDb();
    const r = await runAction(db, owner, spec({ run: async () => { throw new QuotaExceededError(); } }));
    expect(r).toEqual({ ok: false, code: "quota_exceeded", message: QUOTA_MESSAGE });
  });
  it("any other error is rethrown, not swallowed", async () => {
    const { db } = fakeDb();
    await expect(runAction(db, owner, spec({ run: async () => { throw new Error("boom"); } }))).rejects.toThrow("boom");
  });
});
