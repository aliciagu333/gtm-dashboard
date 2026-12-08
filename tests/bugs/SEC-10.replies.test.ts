// SEC-10 re-test for BP-15 (home BP-02): a reply body is rendered as plain text on the reply card
// (React text nodes, the plain-text renderer); no element is ever created from it.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ReplyCard } from "@/components/replies/ReplyCard";

const PAYLOADS = ['<img src=x onerror="alert(1)">', "<script>alert(document.cookie)</script>", "[x](javascript:alert(1))", "<svg/onload=alert(1)>", '<a href="javascript:alert(1)">click</a>'];

const card = (message: string) => ({
  replyId: "r1",
  person: "Dana Reyes",
  company: "Brightwell Freight",
  receivedAt: "2026-12-04T17:00:00.000Z",
  message,
  intentLabel: "interested",
  decision: "Suggest a call Thursday or Friday",
  draft: message,
  contentHash: "h",
});

describe("SEC-10 reply bodies render as plain text", () => {
  it("creates no script, img, svg or javascript: link from any payload in the message or the draft", () => {
    for (const p of PAYLOADS) {
      const html = renderToStaticMarkup(createElement(ReplyCard, { card: card(p), nowMs: Date.parse("2026-12-04T17:40:00.000Z") }));
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/<img/i);
      expect(html).not.toMatch(/<svg/i);
      expect(html).not.toMatch(/href="javascript:/i);
      expect(html).not.toMatch(/dangerouslySetInnerHTML/);
    }
  });
});
