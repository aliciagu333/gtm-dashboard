import { describe, expect, it } from "vitest";
import { moveState, addressMatches } from "@/lib/app/site-address";

// DB-115: opening from a different address than the permanent one shows the guided
// "we moved" screen, not an empty workspace.
describe("DB-115 site address move guard", () => {
  it("detects a moved address and offers guidance", () => {
    const s = moveState("https://old-address.example", "https://app.example.com");
    expect(s.moved).toBe(true);
    expect(s.message.toLowerCase()).toContain("moved");
  });
  it("does not flag the permanent address", () => {
    expect(addressMatches("https://app.example.com/", "https://app.example.com")).toBe(true);
    expect(moveState("https://app.example.com", "https://app.example.com").moved).toBe(false);
  });
});
