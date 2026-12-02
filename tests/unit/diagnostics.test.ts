import { describe, it, expect } from "vitest";
import { isDiagnosticsEnabled } from "../../src/lib/db/diagnostics";

describe("diagnostics page gating", () => {
  it("is disabled in production and enabled elsewhere", () => {
    expect(isDiagnosticsEnabled("production")).toBe(false);
    expect(isDiagnosticsEnabled("development")).toBe(true);
    expect(isDiagnosticsEnabled("test")).toBe(true);
    expect(isDiagnosticsEnabled(undefined)).toBe(true);
  });
});
