// VIOLATION (CC-34): an acceptance assertion with no resolvable @spec: tag.
import { describe, it, expect } from "vitest";

describe("some feature", () => {
  it("does the thing", () => {
    // no @spec: tag anywhere — the trace check must reject this file
    expect(1 + 1).toBe(2);
  });
});
