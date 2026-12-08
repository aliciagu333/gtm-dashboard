// UI-93 re-test for BP-15 (home BP-05b): right-to-left and non-Latin names on the reply card
// header ("{Name}, {Company} · 40 min ago") are direction-isolated, so punctuation never reorders.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ReplyCard } from "@/components/replies/ReplyCard";

const NOW = Date.parse("2026-12-04T17:40:00.000Z");
const card = (person: string, company: string) => ({
  replyId: "r1",
  person,
  company,
  receivedAt: "2026-12-04T17:00:00.000Z",
  message: "شكرا، مهتم",
  intentLabel: "interested",
  decision: "Suggest a call",
  draft: "Thanks!",
  contentHash: "h",
});

const isolated = (html: string, s: string) => {
  const i = html.indexOf(s);
  if (i < 0) return false;
  const before = html.slice(Math.max(0, i - 80), i);
  return /<bdi[^>]*>$/.test(before) || /dir="auto"[^>]*>$/.test(before) || before.endsWith("⁨");
};

describe("UI-93 mixed-direction reply header", () => {
  it("isolates Arabic, Hebrew, CJK and emoji names and companies", () => {
    for (const [p, c] of [["محمد العلي", "شركة المثال"], ["דנה לוי", "Example Co."], ["佐藤 花子", "株式会社サンプル"], ["Dana 🚀 Reyes", "Rocket (Labs)"]]) {
      const html = renderToStaticMarkup(createElement(ReplyCard, { card: card(p, c), nowMs: NOW }));
      expect(isolated(html, p), p).toBe(true);
      expect(isolated(html, c), c).toBe(true);
      expect(html).toContain("40 min ago");
    }
  });
});
