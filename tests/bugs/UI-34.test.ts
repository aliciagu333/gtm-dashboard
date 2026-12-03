import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { scanNestedInteractive } from "../../tooling/checks/ui-guards.mjs";
import { DecisionPanel } from "@/components/ds/DecisionPanel";

// UI-34: invalid nesting (button in button, a in a). Cards are not buttons; the
// Decision card holds a separate action row.
describe("UI-34 no invalid interactive nesting", () => {
  it("flags a button inside a button", () => {
    expect(scanNestedInteractive("<button>x<button>y</button></button>").ok).toBe(false);
  });

  it("the Decision card root is not a button and its rendered markup has no nested interactive", () => {
    const html = renderToStaticMarkup(
      createElement(DecisionPanel, {
        headline: "Reach out this week",
        person: { initials: "JD", name: "Jane Doe", role: "Head of Operations" },
        stats: { emails: 4, linkedin: 2, overDays: 15 },
        actions: [
          { contract: "GALLERY.approve", label: "Approve", primary: true },
          { contract: "GALLERY.edit", label: "Edit" },
          { contract: "GALLERY.skip", label: "Skip" },
        ],
      }),
    );
    expect(/^\s*<button/i.test(html)).toBe(false);
    expect(scanNestedInteractive(html).ok).toBe(true);
  });
});
