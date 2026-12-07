// BP-09b acceptance: the runbook Alicia follows (deploy, rollback, flip the sending flag, rotate
// the OAuth client, "Google suspended our client") and the plain-language privacy/terms pages.
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

const runbook = () => readFileSync(path.join(ROOT, "docs", "ops", "RUNBOOK.md"), "utf8");

describe("BP-09b docs/ops/RUNBOOK.md", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "docs/ops/RUNBOOK.md: deploy, rollback, flip the sending flag, rotate the OAuth client, handle \"Google suspended our client\""
  it("has a section for each of the five operations", () => {
    const text = runbook();
    const headings = text.split("\n").filter((l) => (l.search(/^#{2,3} /) !== -1)).join("\n").toLowerCase();
    expect(headings).toMatch(/deploy/);
    expect(headings).toMatch(/roll ?back/);
    expect(headings).toMatch(/sending flag|status\.json|stop sending/);
    expect(headings).toMatch(/rotate/);
    expect(headings).toMatch(/suspend/);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "one-click rollback documented"
  it("rollback is one step and says founders' data is untouched", () => {
    const text = runbook().toLowerCase();
    const i = text.search(/^#{2,3} .*roll ?back/m);
    const section = text.slice(i, text.indexOf("\n## ", i + 3) === -1 ? undefined : text.indexOf("\n## ", i + 3));
    expect(section).toMatch(/rollback\.mjs|rollback button|roll back/);
    expect(section).toMatch(/data|database/);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Alicia flips it by a one-line commit"
  it("flipping the sending flag is a one-line edit of public/status.json", () => {
    const text = runbook();
    expect(text).toContain("public/status.json");
    expect(text).toMatch(/"sending":\s*"off"/);
  });
});

describe("BP-09b privacy and terms pages exist as routes", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "Privacy page and Terms on the site, in plain words"
  it("src/app/privacy and src/app/terms pages exist", () => {
    expect(existsSync(path.join(ROOT, "src", "app", "privacy", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(ROOT, "src", "app", "terms", "page.tsx"))).toBe(true);
  });
});
