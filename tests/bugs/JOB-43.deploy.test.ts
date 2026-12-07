// JOB-43 re-test (home BP-03d) for BP-09b: a deploy must not silently kill the site's jobs.
// With no server, the deploy's own watchdog is the post-deploy smoke: it fetches the page and
// status.json from the live site and fails the deploy job (red, never continue-on-error) when
// either is missing, so a broken deploy is noticed at once rather than weeks later.
import { describe, expect, it } from "vitest";
import { smokeCheck } from "../../tooling/ops/smoke.mjs";
import { readWorkflow, stripComments } from "../support/workflow";

describe("JOB-43 a deploy that breaks the site turns red at once", () => {
  it("smoke fails when the site serves no status.json (the flag sends would stop on)", async () => {
    const r = await smokeCheck({
      siteUrl: "https://gtm-dashboard-staging.pages.dev",
      env: "staging",
      fetch: async (u: string) => new Response(new URL(u).pathname === "/" ? "<!doctype html>" : "", { status: new URL(u).pathname === "/" ? 200 : 404 }),
    });
    expect(r.ok).toBe(false);
    expect(r.line).toMatch(/status\.json/);
  });

  it("smoke fails when the site is down", async () => {
    const r = await smokeCheck({
      siteUrl: "https://gtm-dashboard-staging.pages.dev",
      env: "staging",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(r.ok).toBe(false);
  });

  it("deploy.yml runs the smoke after each deploy and never lets it fail quietly", () => {
    const wf = stripComments(readWorkflow("deploy.yml"));
    expect(wf).toMatch(/tooling\/ops\/smoke\.mjs/);
    expect(wf).not.toMatch(/continue-on-error:\s*true/);
  });
});
