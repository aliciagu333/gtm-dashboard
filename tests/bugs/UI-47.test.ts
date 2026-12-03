import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { Info } from "@/components/ds/Info";

// UI-47: the ⓘ is a click popover (not a hover/focus tooltip) and starts hidden, so it
// cannot cover a control that regained focus after a dialog closed.
describe("UI-47 info popover starts hidden", () => {
  it("renders the panel hidden by default with aria-expanded=false", () => {
    const html = renderToStaticMarkup(
      createElement(Info, { id: "t1", label: "What are replies?", text: "Real replies from people, not auto-replies." }),
    );
    expect(html).toMatch(/aria-expanded="false"/);
    expect(html).toMatch(/hidden/);
  });
});
