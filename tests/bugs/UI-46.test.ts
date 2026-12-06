import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { Info } from "@/components/ds/Info";

// UI-46: avoid the Radix menu→dialog focus trap by hand-building. The ⓘ control is a
// button that controls its own panel and carries a real accessible name.
describe("UI-46 info control has a stable accessible pattern", () => {
  it("the ⓘ is a <button> with an accessible label and controls its panel", () => {
    const html = renderToStaticMarkup(
      createElement(Info, { id: "t2", label: "What does approve mean?", text: "You approve each account once." }),
    );
    expect(html).toMatch(/<button[^>]*aria-controls="t2"/);
    expect(html).toMatch(/aria-label="What does approve mean\?"/);
  });
});
