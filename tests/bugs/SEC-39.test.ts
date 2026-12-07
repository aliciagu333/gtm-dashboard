// SEC-39 (BP-14): the extension never uses innerHTML or eval, and holds no secrets. Lint bans
// innerHTML (and friends) in extension/**. The "literal text appears, no script runs" proof with
// draft text `<img src=x onerror=...>` runs in a real browser in tests/e2e/bp-14-extension.spec.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import { ROOT } from "../support/helpers";

async function lintAs(file: string, code: string) {
  const eslint = new ESLint({ cwd: ROOT });
  const [r] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  return r.messages.filter((m) => m.severity === 2).map((m) => m.message).join("\n");
}

describe("SEC-39 no innerHTML or eval in the extension", () => {
  it("lint fails a planted innerHTML, insertAdjacentHTML, eval and new Function in extension/**", async () => {
    for (const code of [
      "export function f(el, t) { el.innerHTML = t; }",
      "export function f(el, t) { el.insertAdjacentHTML('beforeend', t); }",
      "export function f(t) { return eval(t); }",
      "export function f(t) { return new Function(t)(); }",
    ]) {
      expect({ code, errors: (await lintAs("extension/planted.js", code)).length > 0 }).toEqual({ code, errors: true });
    }
  });

  it("the real extension files lint clean and carry no key-shaped strings", async () => {
    for (const f of ["background.js", "fill.js"]) {
      const text = readFileSync(path.join(ROOT, "extension", f), "utf8");
      expect({ f, errors: await lintAs(`extension/${f}`, text) }).toEqual({ f, errors: "" });
      expect(text).not.toMatch(/sk-ant-|GOCSPX-|PRIVATE KEY|Bearer\s/);
    }
  });
});
