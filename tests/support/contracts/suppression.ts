// CT-1/suppression (D172): an in-memory fake of the suppression check and write, and the two
// conformance suites: suppression-check (BP-05a's is_suppressed()) and suppression-write
// (BP-11's suppress()). The fake stores raw values; the real one stores HMAC hashes with the founder's
// pepper (BP-04a–05b pre-flight), which the suites cannot see and do not need to.
import { describe, it, expect } from "vitest";
import type {
  SuppressionChecker,
  SuppressionReason,
  SuppressionTarget,
  Suppressor,
} from "../../../src/lib/contracts/suppression";

const norm = (s: string) => s.trim().toLowerCase();
function keys(t: SuppressionTarget): { email: string | null; domain: string | null } {
  const email = t.email === undefined ? null : norm(t.email);
  const domain = t.domain === undefined ? null : norm(t.domain);
  if (!email && !domain) throw new Error("a suppression target needs an email or a domain");
  return { email, domain };
}

export function createFakeSuppression(): SuppressionChecker & Suppressor {
  const emails = new Set<string>();
  const domains = new Set<string>();
  return {
    // No workspace in the keys: suppression holds in every workspace (GC-D1).
    async isSuppressed(_ws, target) {
      const k = keys(target);
      if (k.email && (emails.has(k.email) || domains.has(k.email.split("@")[1] ?? ""))) return true;
      return !!k.domain && domains.has(k.domain);
    },
    async suppress(_ws, target, _reason: SuppressionReason) {
      const k = keys(target);
      if (k.email) emails.add(k.email);
      if (k.domain) domains.add(k.domain);
    },
  };
}

export type SuppressionSeed = Array<{ target: SuppressionTarget; reason: SuppressionReason }>;

/** suppression-check: `make` returns a checker for workspace ws_1 already holding `seed`. */
export function suppressionCheckConformance(label: string, make: (seed: SuppressionSeed) => Promise<SuppressionChecker>): void {
  describe(`CT-1 suppression-check contract: ${label}`, () => {
    const ws = "ws_1";
    it("nothing is suppressed until something is", async () => {
      const c = await make([]);
      expect(await c.isSuppressed(ws, { email: "jo@acme.example" })).toBe(false);
      expect(await c.isSuppressed(ws, { domain: "acme.example" })).toBe(false);
    });

    it("a suppressed address matches whatever its case and spacing, and only that address", async () => {
      const c = await make([{ target: { email: "Jo@Acme.example" }, reason: "reply_opt_out" }]);
      expect(await c.isSuppressed(ws, { email: "  jo@acme.EXAMPLE " })).toBe(true);
      expect(await c.isSuppressed(ws, { email: "sam@acme.example" })).toBe(false);
      expect(await c.isSuppressed(ws, { domain: "acme.example" })).toBe(false);
    });

    it("a suppressed domain covers every address at it and the domain itself", async () => {
      const c = await make([{ target: { domain: "acme.example" }, reason: "dnc_manual" }]);
      expect(await c.isSuppressed(ws, { domain: "ACME.example" })).toBe(true);
      expect(await c.isSuppressed(ws, { email: "anyone@acme.example" })).toBe(true);
      expect(await c.isSuppressed(ws, { email: "jo@other.example" })).toBe(false);
    });

    it("a suppression holds in every workspace, not only the one it came from (GC-D1)", async () => {
      const c = await make([{ target: { email: "jo@acme.example" }, reason: "unsubscribe_link" }]);
      expect(await c.isSuppressed("ws_2", { email: "jo@acme.example" })).toBe(true);
    });

    it("a target with neither an email nor a domain is refused", async () => {
      const c = await make([]);
      await expect(c.isSuppressed(ws, {})).rejects.toThrow();
    });
  });
}

/** suppression-write: `make` returns a fresh checker and suppressor over the same store. */
export function suppressionWriteConformance(
  label: string,
  make: () => Promise<{ checker: SuppressionChecker; suppressor: Suppressor }>,
): void {
  describe(`CT-1 suppression-write contract: ${label}`, () => {
    const ws = "ws_1";
    it("after suppress() the address is suppressed at once, and doing it twice is harmless", async () => {
      const { checker, suppressor } = await make();
      await suppressor.suppress(ws, { email: "jo@acme.example" }, "unsubscribe_link");
      await suppressor.suppress(ws, { email: "JO@acme.example" }, "reply_opt_out");
      expect(await checker.isSuppressed(ws, { email: "jo@acme.example" })).toBe(true);
    });

    it("an opt-out written in one workspace stops sends from every other (GC-D1)", async () => {
      const { checker, suppressor } = await make();
      await suppressor.suppress("ws_2", { email: "jo@acme.example" }, "reply_opt_out");
      expect(await checker.isSuppressed(ws, { email: "jo@acme.example" })).toBe(true);
    });

    it("suppressing a domain covers its addresses", async () => {
      const { checker, suppressor } = await make();
      await suppressor.suppress(ws, { domain: "acme.example" }, "dnc_manual");
      expect(await checker.isSuppressed(ws, { email: "sam@acme.example" })).toBe(true);
    });

    it("the write side offers no way to remove a suppression (GC-D4)", async () => {
      const { suppressor } = await make();
      const names = new Set<string>([...Object.keys(suppressor), ...Object.getOwnPropertyNames(Object.getPrototypeOf(suppressor))]);
      expect([...names].filter((n) => /remove|delete|unsuppress|clear/i.test(n))).toEqual([]);
    });

    it("a target with neither an email nor a domain is refused", async () => {
      const { suppressor } = await make();
      await expect(suppressor.suppress(ws, {}, "import")).rejects.toThrow();
    });
  });
}
