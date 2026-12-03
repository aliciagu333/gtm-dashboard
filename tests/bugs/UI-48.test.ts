import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { Disclosure } from "@/components/ds/Disclosure";

// UI-48: disclosures expose aria-expanded and aria-controls.
describe("UI-48 disclosure aria state", () => {
  it("renders aria-expanded (false when closed) and aria-controls pointing at its region", () => {
    const html = renderToStaticMarkup(
      createElement(Disclosure, { id: "seq", label: "Show sequence", contract: "CMP.disclosure.sequence" }, "steps"),
    );
    expect(html).toMatch(/aria-expanded="false"/);
    expect(html).toMatch(/aria-controls="seq"/);
    expect(html).toMatch(/id="seq"/);
  });
});
