// SEC-44: error pages/exceptions must not leak stack traces, file paths, SQL or
// secrets. toSafeError is unit-tested; here we also statically assert the error
// pages render only the safe message + id, never the raw error.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { toSafeError } from "@/lib/errors";
import { ROOT } from "../support/helpers";

describe("SEC-44 no error-detail leak", () => {
  it("toSafeError returns a generic message and id, never the input", () => {
    const s = toSafeError(new Error("/src/server/db.ts: syntax error near FROM"));
    expect(s.message).not.toMatch(/\.ts|FROM|src\//);
    expect(s).toHaveProperty("id");
  });

  for (const page of ["error.tsx", "global-error.tsx"]) {
    it(`${page} does not render error.message or error.stack`, () => {
      const src = readFileSync(path.join(ROOT, "src", "app", page), "utf8");
      expect(src).not.toMatch(/\{\s*error\.message\s*\}/);
      expect(src).not.toMatch(/error\.stack/);
      expect(src).toMatch(/toSafeError/);
    });
  }
});
