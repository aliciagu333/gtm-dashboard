// UI-17 (re-tested at BP-04a; home BP-07): a validation error must never wipe the founder's edits.
// Setup step 2's confirm screen uses controlled inputs (no React form action that auto-resets
// uncontrolled fields), so when "Looks right" is refused the error shows and every edited
// answer is still in its field. The e2e (tests/e2e/bp-04a-setup.spec.ts) proves it in a browser.
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CompanyConfirm, CompanyEntry } from "@/components/setup/CompanyStep";

const noop = () => {};

describe("UI-17 setup answers survive a validation error", () => {
  it("with an error on one answer, the error shows and the edited answers stay in their fields", () => {
    const html = renderToStaticMarkup(
      createElement(CompanyConfirm, {
        fields: { product: "", customer: "Support leads at SaaS companies (edited)", value: "Answers in half the time (edited)", offering_kind: "services" as const },
        errors: { product: "Add what you sell" },
        fromUrl: false,
        busy: false,
        onChange: noop,
        onConfirm: noop,
      }),
    );
    expect(html).toContain("Add what you sell");
    expect(html).toMatch(/name="profile-customer"[^>]*value="Support leads at SaaS companies \(edited\)"|value="Support leads at SaaS companies \(edited\)"[^>]*name="profile-customer"/);
    expect(html).toMatch(/name="profile-value"[^>]*value="Answers in half the time \(edited\)"|value="Answers in half the time \(edited\)"[^>]*name="profile-value"/);
    expect(html).toMatch(/value="services"[^>]*checked=""|checked=""[^>]*value="services"/);
    expect(html).toMatch(/aria-invalid="true"/);
  });

  it("the text path keeps what was written when it is refused", () => {
    const html = renderToStaticMarkup(
      createElement(CompanyEntry, {
        mode: "text",
        url: "",
        text: "We sell docs search",
        urlError: null,
        textError: "Add a sentence about what you sell",
        message: null,
        busy: false,
        onUrlChange: noop,
        onTextChange: noop,
        onReadSite: noop,
        onToggleText: noop,
        onContinueText: noop,
      }),
    );
    expect(html).toContain("We sell docs search");
    expect(html).toContain("Add a sentence about what you sell");
  });

  it("setup step 2 never uses an uncontrolled form action that resets fields", () => {
    const src = readFileSync(path.join(process.cwd(), "src", "components", "setup", "CompanyStep.tsx"), "utf8");
    expect(src).not.toMatch(/<form[^>]*\baction=/);
    expect(src).not.toMatch(/defaultValue=/);
    expect(src).not.toMatch(/useActionState|useFormState/);
  });
});
