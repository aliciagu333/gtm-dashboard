import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { missingPaths } from "../../tooling/checks/contract.mjs";
import { handle as anthropic } from "@/fakes/anthropic";
import { toSafeError } from "@/lib/errors";
import { ROOT, fixture } from "../support/helpers";

describe("CC-35 engines, CC-36 fakes, SEC-44 error pages", () => {
  // @spec: prompts/BP-00a-build-rails.md "Then it runs on Chromium, WebKit and Firefox and a failure on one engine fails the build"
  it("runs e2e on Chromium, WebKit and Firefox (config + CI)", () => {
    const cfg = readFileSync(path.join(ROOT, "playwright.config.ts"), "utf8");
    for (const e of ["chromium", "webkit", "firefox"]) expect(cfg).toMatch(new RegExp(e, "i"));
    const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    for (const e of ["chromium", "webkit", "firefox"]) expect(ci).toMatch(new RegExp(e, "i"));
  });

  // @spec: prompts/BP-00a-build-rails.md "Given a fake (Gmail, Drive, sign-in, Anthropic) whose behaviour differs from a recorded real response"
  it("fails the contract test when a fake drifts from a recorded response", () => {
    const rec = JSON.parse(readFileSync(fixture("fake-drift", "anthropic-extra-field.json"), "utf8"));
    const missing = missingPaths(rec.response, anthropic(rec.request));
    expect(missing.length).toBeGreaterThan(0);
  });

  // @spec: prompts/BP-00a-build-rails.md "Given a server error in production mode When the error page renders Then no stack trace, file path or secret appears"
  it("shows no stack trace, file path or secret in a production error", () => {
    const safe = toSafeError(new Error("/src/db.ts SELECT fail sk-ant-REDACTED"));
    expect(safe.message).not.toMatch(/\.ts|SELECT|sk-ant/);
    for (const page of ["error.tsx", "global-error.tsx"]) {
      const src = readFileSync(path.join(ROOT, "src", "app", page), "utf8");
      expect(src).not.toMatch(/\{\s*error\.message\s*\}/);
      expect(src).not.toMatch(/error\.stack/);
    }
  });
});
