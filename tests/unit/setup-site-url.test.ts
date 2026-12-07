// BP-04a setup step 2: the website address the founder pastes. A bare domain is read as an
// https address; private, local and invalid addresses are refused before any fetch, and so is
// LinkedIn (no LinkedIn-derived data). Pure checks, no network.
import { describe, it, expect } from "vitest";
import { checkSiteUrl } from "@/lib/setup/site-url";
import { draftFromText } from "@/lib/setup/profile";

describe("checkSiteUrl", () => {
  it("accepts a public website, with or without https://, and normalises it", () => {
    expect(checkSiteUrl("acme-docs.example")).toEqual({ ok: true, url: "https://acme-docs.example/" });
    expect(checkSiteUrl("  https://www.Acme-Docs.example/about  ")).toEqual({ ok: true, url: "https://www.acme-docs.example/about" });
    expect(checkSiteUrl("http://acme.co.uk")).toEqual({ ok: true, url: "http://acme.co.uk/" });
    expect(checkSiteUrl("https://acme-docs.example:443/")).toEqual({ ok: true, url: "https://acme-docs.example/" });
  });

  it("refuses private, local and link-local addresses", () => {
    for (const u of [
      "localhost",
      "http://localhost:3000",
      "http://app.localhost/",
      "http://127.0.0.1",
      "http://127.1.2.3/",
      "http://0.0.0.0/",
      "http://10.1.2.3/",
      "http://172.16.0.1/",
      "http://172.31.255.255/",
      "http://192.168.0.1/",
      "http://169.254.169.254/",
      "http://100.64.0.1/",
      "http://[::1]/",
      "http://[fd00::1]/",
      "http://[fe80::1]/",
      "http://[::ffff:192.168.0.1]/",
      "https://printer.local/",
      "https://wiki.internal/",
      "https://router.lan/",
      "https://intranet/",
      "https://acme-docs.example:8080/",
      "https://me:secret@acme-docs.example/",
      "http://2130706433/",
      "http://0x7f000001/",
    ]) {
      const r = checkSiteUrl(u);
      expect(r.ok, u).toBe(false);
      if (!r.ok) expect(r.reason, u).toBe("private");
    }
  });

  it("refuses what is not a website address", () => {
    for (const u of ["", "   ", "not a website", "acme", "ftp://acme-docs.example/", "javascript:alert(1)", "mailto:a@b.example", "https://", "data:text/html,hi", "https://acme_docs..example/"]) {
      const r = checkSiteUrl(u);
      expect(r.ok, u).toBe(false);
      if (!r.ok) expect(r.reason, u).toBe("invalid");
    }
  });

  it("refuses LinkedIn, however it is spelled", () => {
    for (const u of ["linkedin.com/company/acme", "https://www.linkedin.com/in/jo", "https://LNKD.IN/abc", "https://uk.linkedin.com/company/acme"]) {
      const r = checkSiteUrl(u);
      expect(r.ok, u).toBe(false);
      if (!r.ok) expect(r.reason, u).toBe("linkedin");
    }
  });

  it("every refusal has a plain message with no internal codes", () => {
    for (const u of ["localhost", "acme", "linkedin.com"]) {
      const r = checkSiteUrl(u);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.message.length).toBeGreaterThan(10);
        expect(r.message).not.toMatch(/invalid|private_|error|\bURL\b/);
      }
    }
  });
});

describe("draftFromText", () => {
  it("splits about 3 sentences into what you sell, who buys it and why", () => {
    const r = draftFromText("We sell Acme Docs, a search tool for help-center articles. Support teams at software companies buy it. They answer customer questions faster.");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields.product).toMatch(/search tool for help-center articles/);
    expect(r.fields.customer).toMatch(/Support teams at software companies/);
    expect(r.fields.value).toMatch(/answer customer questions faster/);
    expect(r.fields.offering_kind).toBe("product");
  });

  it("keeps extra sentences in the value and leaves missing answers empty for the founder to fill", () => {
    const four = draftFromText("Docs search. For support teams. Faster answers! Fewer tickets?");
    expect(four.ok && four.fields.value).toMatch(/Faster answers! Fewer tickets\?/);
    const one = draftFromText("We sell docs search for support teams");
    expect(one.ok).toBe(true);
    if (one.ok) expect(one.fields).toMatchObject({ product: "We sell docs search for support teams", customer: "", value: "" });
  });

  it("an empty text asks for a sentence", () => {
    for (const t of ["", "   ", "\n\t"]) expect(draftFromText(t)).toEqual({ ok: false, message: "Add a sentence about what you sell" });
  });
});
