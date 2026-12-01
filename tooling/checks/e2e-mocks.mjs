// CC-06: an e2e test must not mock the first-party module under test, nor stub our
// own same-origin API — the real integration has to run.
import { walk, read, lineOf, result } from "./_util.mjs";

export function scanE2eMocks(paths) {
  const violations = [];
  for (const file of walk(paths, { exts: [".ts", ".tsx", ".mts", ".spec.ts", ".test.ts"] })) {
    const text = read(file);
    for (const m of text.matchAll(/\bvi\.mock\(\s*["'`](@\/|\.\.?\/)/g)) {
      violations.push(`${file}:${lineOf(text, m.index)}: vi.mock of a first-party module in an e2e test`);
    }
    for (const m of text.matchAll(/\bpage\.route\(\s*["'`][^"'`]*(\/api\/|\*\*\/api)/g)) {
      violations.push(`${file}:${lineOf(text, m.index)}: page.route stubs our own same-origin API`);
    }
  }
  return result(violations);
}
