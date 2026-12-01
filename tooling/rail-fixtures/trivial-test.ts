// VIOLATION (CC-05): tests that pass trivially — a bare truthy assertion and a
// test with no assertion at all.
import { describe, it, expect } from "vitest";

describe("trivial", () => {
  it("asserts nothing meaningful", () => {
    expect(true).toBe(true);
  });
  it("has no assertion at all", () => {
    const x = 1 + 1;
    void x;
  });
});
