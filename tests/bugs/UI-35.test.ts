import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { Button } from "@/components/ds/Button";

// UI-35: a click before hydration must not be a silent no-op. A critical action renders
// disabled until the app is hydrated (data-hydrated on body), so the click can't be lost.
describe("UI-35 no pre-hydration no-op", () => {
  it("a pending-until-hydrated button renders disabled", () => {
    const html = renderToStaticMarkup(
      createElement(Button, { contract: "GALLERY.approve", pendingUntilHydrated: true }, "Approve"),
    );
    expect(html).toMatch(/disabled/);
  });
  it("a normal button renders enabled with its contract id", () => {
    const html = renderToStaticMarkup(createElement(Button, { contract: "GALLERY.edit" }, "Edit"));
    expect(html).toMatch(/data-contract="GALLERY.edit"/);
    expect(html).not.toMatch(/disabled/);
  });
});
