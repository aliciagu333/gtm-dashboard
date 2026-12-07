// UI-65 re-test for BP-11 (home BP-04a): the legal identity form uses correct autocomplete tokens
// (organisation and street address are the founder's own business details), distinct names, and
// autocomplete off on the non-personal fields, so autofill can't put personal data in the wrong box.
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { LegalIdentityForm } from "@/components/setup/LegalIdentityForm";

describe("UI-65 legal identity form autofill", () => {
  it("organization / street-address tokens, distinct names, off for the rest", () => {
    const html = renderToStaticMarkup(createElement(LegalIdentityForm, { initial: null, onSave: async () => ({ ok: true }) }));
    const inputs = [...html.matchAll(/<(input|textarea)\b[^>]*>/g)].map((m) => m[0]);
    const attr = (tag: string, a: string) => new RegExp(`${a}="([^"]*)"`).exec(tag)?.[1] ?? null;
    const byName = new Map(inputs.map((t) => [attr(t, "name"), t]));
    expect(byName.size).toBe(inputs.length); // every field has its own name
    expect(attr(byName.get("legal_entity")!, "autocomplete")).toBe("organization");
    expect(attr(byName.get("postal_address")!, "autocomplete")).toBe("street-address");
    expect(attr(byName.get("privacy_url")!, "autocomplete")).toBe("off");
    expect(attr(byName.get("retention_months")!, "autocomplete")).toBe("off");
  });
});
