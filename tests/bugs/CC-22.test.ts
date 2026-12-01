// CC-22: a static, no-server app must have no server actions ('use server'). The
// site checker enforces this (and, with the action wrapper from BP-03, the
// one-wrapper rule the server stack would otherwise need).
import { describe, expect, it } from "vitest";
import { scanServerCode } from "../../tooling/checks/site.mjs";
import { fixture } from "../support/helpers";

describe("CC-22 no server actions", () => {
  it("flags a 'use server' directive", () => {
    const r = scanServerCode([fixture("use-server.ts")]);
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/use server/);
  });

  it("passes clean client/source code", () => {
    const r = scanServerCode([fixture("..", "..", "src", "lib", "clock.ts")]);
    expect(r.ok).toBe(true);
  });
});
