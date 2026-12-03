// UI-28: a Link prefetch or a GET must never cause a side effect. This is a static site with
// no server routes, so a destructive/auth action (sign out, disconnect, delete, back up,
// restore, revoke) must be a button that runs code on click — never an <a>/<Link href>
// a prefetch or a mail scanner could trigger. A scanner proves the rule and the real UI obeys it.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findSideEffectLinks } from "../../src/lib/ui/safe-links";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");

function tsx(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...tsx(p));
    else if (e.name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("UI-28 no side-effecting GET links", () => {
  it("flags a destructive <a href> and accepts a button", () => {
    expect(findSideEffectLinks('<a href="/signout">Sign out</a>').length).toBeGreaterThan(0);
    expect(findSideEffectLinks('<Link href="/disconnect">x</Link>').length).toBeGreaterThan(0);
    expect(findSideEffectLinks('<button onClick={disconnect}>Disconnect</button>')).toEqual([]);
  });

  it("every component/page in src obeys the rule", () => {
    const offenders: string[] = [];
    for (const f of [...tsx(path.join(SRC, "app")), ...tsx(path.join(SRC, "components"))]) {
      const hits = findSideEffectLinks(readFileSync(f, "utf8"));
      if (hits.length) offenders.push(`${path.relative(SRC, f)}: ${hits.join(", ")}`);
    }
    expect(offenders).toEqual([]);
  });
});
