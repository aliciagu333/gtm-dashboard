// AI-70: opt-out detection is a code keyword net with no model call, so it keeps working
// during a model outage.
import { describe, expect, it } from "vitest";
import { isOptOut } from "@/lib/jobs/optout";

describe("AI-70 opt-out net runs in code, not the model", () => {
  it("detects opt-out phrases with no model call", () => {
    expect(isOptOut("please remove me")).toBe(true);
    expect(isOptOut("UNSUBSCRIBE")).toBe(true);
    expect(isOptOut("stop")).toBe(true);
    expect(isOptOut("take me off your list")).toBe(true);
  });

  it("does not flag a normal reply", () => {
    expect(isOptOut("Sure, let's find a time next week")).toBe(false);
  });
});
