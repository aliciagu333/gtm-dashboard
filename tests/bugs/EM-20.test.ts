// EM-20 (BP-09b, D420): a consent screen left in "Testing" ends every founder's Google access
// after 7 days. Nothing can read Google's consent screen without a server, so Alicia records
// google_consent_status in status.json and the production deploy check fails unless it says
// in_production. The deploy workflow runs that check before the production upload.
import { describe, expect, it } from "vitest";
import { googleStatusCheck } from "../../tooling/ops/google-status.mjs";
import { readWorkflow, jobs, stripComments } from "../support/workflow";

describe("EM-20 production consent screen must be 'In production'", () => {
  it("fails the production check for testing / missing status, in plain words", () => {
    for (const v of ["testing", "Testing", "", null]) {
      const r = googleStatusCheck({ sending: "on", message: "", google_consent_status: v, google_users: 1, google_verification: "unverified" });
      expect(r.level, String(v)).toBe("fail");
      expect(r.line).toMatch(/7 days/);
    }
    expect(googleStatusCheck({ sending: "on", message: "", google_consent_status: "in_production", google_users: 1, google_verification: "unverified" }).level).toBe("ok");
  });

  it("deploy.yml runs the Google check in the production job before uploading", () => {
    const wf = stripComments(readWorkflow("deploy.yml"));
    const prod = [...jobs(wf).values()].find((j) => /environment:\s*(name:\s*)?production\b/.test(j) || /name:\s*production\b/.test(j));
    expect(prod, "a production job").toBeDefined();
    const check = prod!.search(/google-status\.mjs/);
    const upload = prod!.search(/tooling\/ops\/deploy\.mjs|pages deploy/);
    expect(check, "production job runs tooling/ops/google-status.mjs").toBeGreaterThan(-1);
    expect(upload).toBeGreaterThan(check);
  });
});
