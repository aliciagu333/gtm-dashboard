// DB-75 (BP-09b, browser-first): seed and sample data never mix with real data. There is no
// server database to query, so the guards are: seeds run only against local targets (never
// the staging or production address), every address in seed/sample/fake data is an RFC 2606
// reserved domain, and the send guard refuses a reserved-domain recipient on deployed sites.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { assertSeedEnvLocal } from "@/lib/seed-guard";
import { assertAllowedRecipient } from "@/lib/send-guard";
import { walk } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

const RESERVED = /@([a-z0-9-]+\.)*(example\.(com|org|net)|test|invalid|localhost)$/i;

describe("DB-75 seed data stays out of real use", () => {
  it("seeding refuses the staging and production sites", () => {
    expect(() => assertSeedEnvLocal("https://gtm-dashboard-df4.pages.dev")).toThrow();
    expect(() => assertSeedEnvLocal("https://gtm-dashboard-staging.pages.dev")).toThrow();
    expect(() => assertSeedEnvLocal("http://localhost:3000")).not.toThrow();
  });

  it("the send guard refuses a reserved-domain (seed) recipient on every deployed site, production included", () => {
    // Deployed sites (staging, production) talk to real Gmail, so a seed address never goes out
    // there, even if someone allowlisted it. Local development and tests send only to the fake
    // Gmail, where BP-03e's tests use reserved addresses on purpose (tests/support/mail.ts).
    for (const appEnv of ["production", "staging"] as const) {
      expect(() => assertAllowedRecipient({ appEnv, to: "dana@example.com", allowlist: ["dana@example.com"] }), appEnv).toThrow();
      expect(() => assertAllowedRecipient({ appEnv, to: "ops@acme.test", allowlist: ["ops@acme.test"] }), appEnv).toThrow();
    }
    expect(() => assertAllowedRecipient({ appEnv: "production", to: "dana@acme.io", allowlist: [] })).not.toThrow();
  });

  it("every email address in fakes, seeds and sample data uses a reserved domain or the test-recipient list", () => {
    const allow = new Set<string>(
      JSON.parse(readFileSync(path.join(ROOT, "tooling", "test-recipients.json"), "utf8")).recipients.map((a: string) => a.toLowerCase()),
    );
    const files = walk([path.join(ROOT, "src", "fakes"), path.join(ROOT, "src", "lib", "sample")], { exts: [".ts", ".tsx", ".json", ".sql"] });
    const bad: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
        const a = m[0].toLowerCase();
        if (!RESERVED.test(a) && !allow.has(a)) bad.push(`${path.relative(ROOT, f)}: ${a}`);
      }
    }
    expect([...new Set(bad)]).toEqual([]);
  });
});
