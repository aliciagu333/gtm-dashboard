import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { EvidenceCard } from "@/components/accounts/EvidenceCard";

// SEC-10 (re-tested at BP-06; the locked tests/bugs/SEC-10.test.ts is unchanged): scraped
// quotes, claims, company and person names render on the account page as plain text, and a
// source link is https only. The Playwright half (no dialog fires on the rendered page) is in
// tests/e2e/bp-06-account.spec.ts.
//
// API fixed here: EvidenceCard({ card }) with card = readAccountPage's card shape.
const PAYLOADS = [
  '<img src=x onerror="alert(1)">',
  "<script>alert(document.cookie)</script>",
  "[x](javascript:alert(1))",
  "<svg/onload=alert(1)>",
  '"><iframe src="javascript:alert(1)">',
];
const card = (over: Record<string, unknown>) => ({
  cardId: "c1",
  claim: "Acme reconciles invoices by hand",
  quote: "hiring a second operations analyst to reconcile invoices by hand",
  url: "https://acme.example/jobs/analyst",
  publishedAt: "2026-11-30T00:00:00.000Z",
  ageLabel: "7 days old",
  stale: false,
  sourceGone: false,
  wrong: false,
  disconfirming: false,
  ...over,
});

describe("SEC-10 account page renders untrusted text as text (BP-06)", () => {
  it("a payload in the claim or quote creates no element", () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-10 "G an XSS payload corpus ... injected as ... page quote, company name"
    for (const p of PAYLOADS) {
      for (const field of ["claim", "quote"]) {
        const html = renderToStaticMarkup(createElement(EvidenceCard, { card: card({ [field]: p }) }));
        expect(html, `${field}: ${p}`).not.toMatch(/<(script|img|svg|iframe)\b/i);
        expect(html).not.toMatch(/\son\w+=/i);
      }
    }
  });

  it("a source link is https only: javascript:, data: and http: URLs are not rendered as links", () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-10 "Validate URL schemes (`https:` only) for links"
    for (const url of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "http://acme.example/x", "JaVaScRiPt:alert(1)"]) {
      const html = renderToStaticMarkup(createElement(EvidenceCard, { card: card({ url }) }));
      expect(html).not.toMatch(/href="(?!https:)/i);
    }
    const ok = renderToStaticMarkup(createElement(EvidenceCard, { card: card({}) }));
    expect(ok).toMatch(/href="https:\/\/acme\.example\/jobs\/analyst"/);
    expect(ok).toMatch(/rel="[^"]*noopener[^"]*"/);
    expect(ok).toMatch(/target="_blank"/);
  });

  it("a gone source shows \"Source no longer available\" with no link", () => {
    // @spec: prompts/BP-06 CARD.source "Dead link: shown as \"Source no longer available\""
    const html = renderToStaticMarkup(createElement(EvidenceCard, { card: card({ sourceGone: true }) }));
    expect(html).toContain("Source no longer available");
    expect(html).not.toMatch(/<a\b/);
  });
});
