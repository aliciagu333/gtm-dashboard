import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// UI-32 (home BP-06; browser-first rewrite D132, D380): the static export supports no
// intercepting routes and no dynamic segment without generateStaticParams, so the account
// page is one fixed route, /accounts/view?id=…, that reads its search param inside a
// Suspense boundary. If a parallel slot (@slot) is ever used, it has a default.
const APP = "src/app";

function dirs(d: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(d)) {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) out.push(p, ...dirs(p));
  }
  return out;
}

describe("UI-32 routes the static export can build", () => {
  it("no [param] folder without generateStaticParams, no intercepting (.) folder, every @slot has a default", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-32 "a test finds no `[param]` folder without `generateStaticParams` and no `(.)` intercepting folder under `src/app`"
    for (const d of dirs(APP)) {
      const name = path.basename(d);
      expect(name, d).not.toMatch(/^\(\.{1,3}\)|^\(\.\.\)\(\.\.\)/);
      if (/^\[.+\]$/.test(name)) {
        const page = ["page.tsx", "page.ts", "layout.tsx"].map((f) => path.join(d, f)).find(existsSync);
        expect(page && readFileSync(page, "utf8"), `${d} needs generateStaticParams`).toMatch(/generateStaticParams/);
      }
      if (name.startsWith("@")) expect(["default.tsx", "default.ts", "default.js"].some((f) => existsSync(path.join(d, f))), `${d} default`).toBe(true);
    }
  });

  it("the account page is /accounts/view and reads ?id= inside a Suspense boundary", () => {
    // @spec: prompts/BP-06 scope "Routing (D380, UI-32): ... `/accounts/view?id=…` (search param read inside a Suspense boundary)"
    const page = path.join(APP, "accounts", "view", "page.tsx");
    expect(existsSync(page), "src/app/accounts/view/page.tsx").toBe(true);
    const src = readFileSync(page, "utf8");
    expect(src).toMatch(/Suspense/);
    expect(dirs(path.join(APP, "accounts")).some((d) => /\[.+\]$/.test(d))).toBe(false);
  });
});
