// EM-25: Scope creep: one mail adapter with a fixed scope list [read, send]; nothing else requests mail scopes.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { SCOPE, GMAIL_SCOPES } from "../../src/lib/auth/scopes";
import { gmailConnectScopes } from "../../src/lib/mail/consent";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = path.join(dir, e);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(e) ? [p] : [];
  });
}

describe("EM-25 only the adapter requests mail scopes, and only read + send", () => {
  it("the Gmail scope list equals [read, send] and no wider mail scope appears in src", () => {
    expect([...GMAIL_SCOPES].sort()).toEqual([SCOPE.gmailReadonly, SCOPE.gmailSend].sort());
    expect(gmailConnectScopes()).toEqual(expect.arrayContaining([SCOPE.gmailSend, SCOPE.gmailReadonly]));
    const wide = /gmail\.(modify|compose|insert|labels|settings|metadata)|auth\/gmail\b(?!\.)|mail\.google\.com/;
    const hits = files(path.join(ROOT, "src")).filter((f) => !f.includes(`${path.sep}fakes${path.sep}`) && wide.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
