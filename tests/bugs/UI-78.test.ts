import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { FieldError } from "@/components/ds/FieldError";

// UI-78: form errors are linked to their field (aria-invalid + aria-describedby) and
// can be focused.
describe("UI-78 linked form errors", () => {
  it("renders an error element with a stable id and a field wired by aria-describedby", () => {
    const html = renderToStaticMarkup(
      createElement(FieldError, { fieldId: "instruction", message: "Keep it under 280 characters." }),
    );
    expect(html).toMatch(/id="instruction-error"/);
    expect(html).toMatch(/aria-invalid="true"/);
    expect(html).toMatch(/aria-describedby="instruction-error"/);
    expect(html).toContain("Keep it under 280 characters.");
  });
});
