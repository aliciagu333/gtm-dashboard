// EM-23: A Workspace admin restriction (admin_policy_enforced) shows the admin-approval path, not a generic error.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { interpretGmailConsent } from "../../src/lib/mail/consent";
import { T0 } from "../support/mail";

describe("EM-23 admin restriction on connect", () => {
  it("admin_policy_enforced shows the admin-approval path", () => {
    for (const resp of [
      { error: "access_denied", error_description: "admin_policy_enforced" },
      { error: "admin_policy_enforced" },
    ]) {
      const r = interpretGmailConsent(resp, { nowMs: T0, accountEmail: FOUNDER });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe("admin_blocked");
        expect(r.message).toMatch(/admin/i);
        expect(r.message).not.toMatch(/try again/i);
      }
    }
  });
});
