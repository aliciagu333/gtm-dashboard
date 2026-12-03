import { describe, expect, it } from "vitest";
import { compareSchema, shouldGoReadOnly, NEW_VERSION_MESSAGE } from "@/lib/app/version";

// UI-94: a service worker must not leave an old tab talking to a migrated database. An
// old tab that sees a newer schema goes read-only and shows the reload banner.
describe("UI-94 old tab goes read-only on a newer schema", () => {
  it("an older tab observing a newer schema is read-only", () => {
    expect(shouldGoReadOnly(1, 2)).toBe(true);
    expect(compareSchema(1, 2)).toBe("older");
  });
  it("a same-version tab can write", () => {
    expect(shouldGoReadOnly(2, 2)).toBe(false);
  });
  it("there is a plain reload message", () => {
    expect(NEW_VERSION_MESSAGE).toMatch(/reload/i);
  });
});
