// CC-06: an e2e test that mocks the first-party module under test (or stubs our
// own same-origin API) must be rejected — the real integration has to run.
import { describe, expect, it } from "vitest";
import { scanE2eMocks } from "../../tooling/checks/e2e-mocks.mjs";
import { fixture } from "../support/helpers";

describe("CC-06 e2e over-mock ban", () => {
  it("flags vi.mock of a first-party module and page.route of a same-origin API", () => {
    const r = scanE2eMocks([fixture("e2e-overmock.spec.ts")]);
    expect(r.ok).toBe(false);
    const text = r.violations.join("\n");
    expect(text).toMatch(/vi\.mock|page\.route/);
  });
});
