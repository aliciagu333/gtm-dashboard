// BR-3 (D137): every state change goes through the one action wrapper. A committed static
// scan fails the build if any file does a direct INSERT/UPDATE/DELETE outside the wrapper
// allowlist, so a careless direct write cannot ship. (The equivalent eslint no-restricted-
// syntax rule is handed to Alicia for the sealed eslint.config.mjs; D137.)
import { describe, it, expect } from "vitest";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanForDirectWrites, findWritesInSource } from "../../src/lib/db/direct-write-scan";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");

describe("BR-3 no direct DB writes outside the action wrapper", () => {
  it("flags a direct write in a non-wrapper file and accepts a wrapper-routed write", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "lint bans writes outside it"
    const direct = `export async function bad(db){ await db.query("insert into people(id) values ($1)", [1]); }`;
    expect(findWritesInSource(direct, { routesThroughWrapper: false }).length).toBeGreaterThan(0);
    const wrapped = `import { runAction } from "./action";
      export const ok = (db) => runAction(db, ctx, { run: async (tx) => { await tx.query("insert into people(id) values ($1)", [1]); } });`;
    expect(findWritesInSource(wrapped, { routesThroughWrapper: true })).toEqual([]);
  });

  it("the whole src tree has zero direct writes outside the wrapper", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "lint bans writes outside it"
    expect(scanForDirectWrites(SRC)).toEqual([]);
  });
});
