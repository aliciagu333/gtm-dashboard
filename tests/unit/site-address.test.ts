import { describe, expect, it } from "vitest";
import { addressMatches, moveState } from "@/lib/app/site-address";

// DB-115: browser data belongs to one exact address. A mismatch shows the guided
// "we moved" screen instead of an empty workspace.
describe("site address guard (DB-115)", () => {
  it("matches the permanent origin ignoring a trailing slash and case", () => {
    expect(addressMatches("https://app.example.com", "https://app.example.com")).toBe(true);
    expect(addressMatches("https://app.example.com/", "https://app.example.com")).toBe(true);
    expect(addressMatches("https://APP.example.com", "https://app.example.com")).toBe(true);
  });

  it("flags a different address and returns a guided move message", () => {
    expect(addressMatches("https://old.example.com", "https://app.example.com")).toBe(false);
    const s = moveState("https://old.example.com", "https://app.example.com");
    expect(s.moved).toBe(true);
    expect(s.permanent).toBe("https://app.example.com");
    expect(s.message.toLowerCase()).toContain("moved");
  });

  it("does not flag a move when the address matches", () => {
    expect(moveState("https://app.example.com", "https://app.example.com").moved).toBe(false);
  });
});
