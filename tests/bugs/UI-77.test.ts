import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { StatusLine } from "@/components/ds/StatusLine";

// UI-77: status messages are programmatically announced via a role=status live region.
describe("UI-77 status announced", () => {
  it("renders a polite role=status region with the message", () => {
    const html = renderToStaticMarkup(createElement(StatusLine, { message: "Sending paused" }));
    expect(html).toMatch(/role="status"/);
    expect(html).toContain("Sending paused");
  });

  it("renders nothing visible when there is no message but keeps the region present", () => {
    const html = renderToStaticMarkup(createElement(StatusLine, { message: "" }));
    expect(html).toMatch(/role="status"/);
  });
});
