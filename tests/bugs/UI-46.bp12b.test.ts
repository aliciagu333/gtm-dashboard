// UI-46 re-test for BP-12b (home BP-02): the pause confirmation is a hand-built modal dialog,
// not a Radix menu-to-dialog chain: role dialog, modal, labelled, its confirm button named.
//   @/components/send/PauseConfirm  PauseConfirm({ open, scope: "workspace" | "mailbox", onConfirm, onCancel })
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { PauseConfirm } from "@/components/send/PauseConfirm";

describe("UI-46 pause confirm dialog", () => {
  it("renders an accessible modal dialog with no Radix menu attributes", () => {
    const html = renderToStaticMarkup(createElement(PauseConfirm, { open: true, scope: "workspace", onConfirm: () => undefined, onCancel: () => undefined }));
    expect(html).toMatch(/role="dialog"/);
    expect(html).toMatch(/aria-modal="true"/);
    expect(html).toMatch(/aria-labelledby="/);
    expect(html).toMatch(/<button[^>]*>[^<]*Pause sending/);
    expect(html).not.toMatch(/data-radix/);
  });
});
