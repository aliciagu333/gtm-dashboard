// UI-65 (home BP-04a): autofill must never put personal data into the wrong field. Setup step 2's
// fields carry correct `autocomplete` tokens: the company website is a URL field (`url`), the
// free-text answers about the company are not personal data (`off`), and every field has its
// own distinct `name`, so a password manager never fills "Company URL" with the user's email.
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { CompanyEntry, CompanyConfirm } from "@/components/setup/CompanyStep";

const noop = () => {};
const entry = (mode: "url" | "text") =>
  renderToStaticMarkup(
    createElement(CompanyEntry, {
      mode,
      url: "",
      text: "",
      urlError: null,
      textError: null,
      message: null,
      busy: false,
      onUrlChange: noop,
      onTextChange: noop,
      onReadSite: noop,
      onToggleText: noop,
      onContinueText: noop,
    }),
  );
const confirm = () =>
  renderToStaticMarkup(
    createElement(CompanyConfirm, {
      fields: { product: "Docs search", customer: "Support teams", value: "Faster answers", offering_kind: "product" as const },
      errors: {},
      fromUrl: true,
      busy: false,
      onChange: noop,
      onConfirm: noop,
    }),
  );

const fields = (html: string) => [...html.matchAll(/<(input|textarea)\b([^>]*)>/g)].map((m) => ({ tag: m[1], attrs: m[2] }));
const attr = (attrs: string, name: string) => attrs.match(new RegExp(`\\b${name}="([^"]*)"`, "i"))?.[1] ?? null; // HTML attribute names are case-insensitive; React 19 serialises autoComplete (D340)
const PERSONAL = /^(email|username|name|given-name|family-name|tel|current-password|new-password|one-time-code)$/;

describe("UI-65 setup fields have correct autocomplete tokens and distinct names", () => {
  it("the company website is a URL field with autocomplete=url, never an email or name field", () => {
    const f = fields(entry("url"));
    const site = f.find((x) => attr(x.attrs, "type") === "url");
    expect(site).toBeDefined();
    expect(attr(site!.attrs, "autocomplete")).toBe("url");
    expect(attr(site!.attrs, "name")).toBe("company-website");
    expect(attr(site!.attrs, "inputmode")).toBe("url");
  });

  it("the text path and the drafted answers are non-personal fields with autocomplete=off", () => {
    const text = fields(entry("text")).filter((x) => x.tag === "textarea");
    expect(text).toHaveLength(1);
    expect(attr(text[0].attrs, "autocomplete")).toBe("off");
    expect(attr(text[0].attrs, "name")).toBe("company-description");
    const answers = fields(confirm()).filter((x) => attr(x.attrs, "type") !== "radio");
    expect(answers.map((x) => attr(x.attrs, "name"))).toEqual(["profile-product", "profile-customer", "profile-value"]);
    for (const a of answers) expect(attr(a.attrs, "autocomplete")).toBe("off");
  });

  it("every field on every setup step 2 screen has an autocomplete token, none personal, and its own name", () => {
    const all = [...fields(entry("url")), ...fields(entry("text")), ...fields(confirm())];
    const names = new Set<string>();
    for (const f of all) {
      const ac = attr(f.attrs, "autocomplete");
      const type = attr(f.attrs, "type");
      const name = attr(f.attrs, "name");
      expect(name, f.attrs).toBeTruthy();
      if (type === "radio") continue; // a radio group shares one name by design
      expect(ac, f.attrs).not.toBeNull();
      expect(ac!, f.attrs).not.toMatch(PERSONAL);
      names.add(`${name}`);
    }
    expect(names.size).toBe(new Set(all.filter((f) => attr(f.attrs, "type") !== "radio").map((f) => attr(f.attrs, "name"))).size);
    expect([...names].sort()).toEqual(["company-description", "company-website", "profile-customer", "profile-product", "profile-value"]);
  });
});
