import { describe, expect, it } from "vitest";
import { GENERIC_ERROR_MESSAGE, toSafeError } from "@/lib/errors";

describe("safe errors (SEC-44)", () => {
  it("never leaks the raw message, SQL, stack or secret", () => {
    const safe = toSafeError(
      new Error("relation people failed: SELECT * FROM people; key=sk-ant-REDACTED"),
    );
    expect(safe.message).toBe(GENERIC_ERROR_MESSAGE);
    expect(safe.message).not.toMatch(/SELECT/i);
    expect(safe.message).not.toMatch(/sk-ant/);
    expect(safe.message).not.toMatch(/people/);
    expect(safe.id).toMatch(/^err_/);
  });

  it("gives a distinct correlation id each time", () => {
    const a = toSafeError(new Error("a"));
    const b = toSafeError(new Error("b"));
    expect(a.id).not.toBe(b.id);
  });
});
