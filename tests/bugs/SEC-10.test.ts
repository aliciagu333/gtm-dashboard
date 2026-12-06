import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { PlainText, hasUnsafeMarkup } from "@/lib/ui/plain-text";

// SEC-10: stored XSS from reply bodies / scraped pages / model output. Untrusted text
// renders as plain text only (React text nodes); no element is created from it.
const PAYLOADS = [
  '<img src=x onerror="alert(1)">',
  "<script>alert(document.cookie)</script>",
  "[x](javascript:alert(1))",
  "<svg/onload=alert(1)>",
];

describe("SEC-10 stored XSS renders as plain text", () => {
  it("creates no script/img/svg element from any payload", () => {
    for (const p of PAYLOADS) {
      const html = renderToStaticMarkup(createElement(PlainText, null, p));
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/<img/i);
      expect(html).not.toMatch(/<svg/i);
      expect(hasUnsafeMarkup(p)).toBe(true);
    }
  });
});
