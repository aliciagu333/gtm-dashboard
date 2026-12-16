// UI-57 re-test for BP-11 (home BP-14): "Copy email" never fails silently. When the clipboard is
// blocked, the panel shows the whole email as selectable text with "Copy failed, select and copy",
// announced in a live region. (The e2e spec bp-11-setup.spec.ts proves it with clipboard denied.)
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { CopyEmailPanel } from "@/components/manual/CopyEmailPanel";

describe("UI-57 copy fallback is visible and announced", () => {
  it("copy_failed: selectable text, the message, and a polite live region", () => {
    const text = "Hi Dana\n\nLane Labs, Inc. · 100 Market St\nReply STOP or click unsubscribe";
    const html = renderToStaticMarkup(createElement(CopyEmailPanel, { subject: "Quick question", text, state: "copy_failed" }));
    expect(html).toMatch(/Copy failed, select and copy/);
    expect(html).toMatch(/aria-live="(polite|assertive)"|role="(status|alert)"/);
    expect(html).toContain("Reply STOP or click unsubscribe");
    expect(html).not.toMatch(/user-select:\s*none/);
  });

  it("copied: says Copied and offers Open your email app", () => {
    const html = renderToStaticMarkup(createElement(CopyEmailPanel, { subject: "Quick question", text: "Hi", state: "copied" }));
    expect(html).toMatch(/Copied/);
    expect(html).toMatch(/Open your email app/);
  });
});
