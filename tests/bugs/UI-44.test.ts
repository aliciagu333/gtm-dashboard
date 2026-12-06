import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { UndoToast } from "@/components/ds/UndoToast";
import { StatusLine } from "@/components/ds/StatusLine";

// UI-44: outcomes are announced in one polite live region, and a toast with an action
// does not auto-dismiss (it stays until dismissed or focus leaves).
describe("UI-44 announced, non-auto-dismissing toast", () => {
  it("the status line is a role=status region carrying the message", () => {
    const html = renderToStaticMarkup(createElement(StatusLine, { message: "Undone" }));
    expect(html).toMatch(/role="status"/);
    expect(html).toContain("Undone");
  });

  it("the undo toast renders an Undo action and a close control (no auto-dismiss timer prop)", () => {
    const html = renderToStaticMarkup(
      createElement(UndoToast, {
        message: "Marked as read.",
        undo: { contract: "CMP.undo", label: "Undo" },
      }),
    );
    expect(html).toMatch(/data-contract="CMP.undo"/);
    expect(html).toMatch(/data-contract="CMP.toast.close"/);
  });
});
