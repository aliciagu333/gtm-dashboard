// DB-55: open redirect in a `next`/return-to parameter. A relative path starting with a
// single "/" is kept; anything that could leave the origin (or a javascript: URI) goes to "/".
import { describe, it, expect } from "vitest";
import { safeNext } from "../../src/lib/auth/redirect";

describe("DB-55 safe next-path (no open redirect)", () => {
  it("keeps a plain in-app relative path", () => {
    expect(safeNext("/today")).toBe("/today");
    expect(safeNext("/data?tab=backups#top")).toBe("/data?tab=backups#top");
  });

  it("sends an off-origin or scheme payload to /", () => {
    for (const bad of [
      "//evil.com",
      "/\\evil.com",
      "https:evil.com",
      "https://evil.com",
      "%2F%2Fevil.com",
      "javascript:alert(1)",
      "\t//evil.com",
    ]) {
      expect(safeNext(bad), `payload ${JSON.stringify(bad)} must be neutralised`).toBe("/");
    }
  });

  it("sends empty / missing to /", () => {
    expect(safeNext("")).toBe("/");
    expect(safeNext(null)).toBe("/");
    expect(safeNext(undefined)).toBe("/");
  });
});
