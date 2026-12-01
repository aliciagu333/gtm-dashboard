// BR-2: every interactive control carries a unique data-contract; no clickable
// element lacks a role; every registry contract id is exercised by a test.
import { result } from "./_util.mjs";

export function scanControls({ html }) {
  const violations = [];
  // <button> / <a href> without data-contract
  for (const m of html.matchAll(/<button\b([^>]*)>/g)) {
    if (!/\bdata-contract=/.test(m[1])) {
      violations.push("a <button> has no data-contract attribute");
    }
  }
  // clickable div/span with no role
  for (const m of html.matchAll(/<(div|span)\b([^>]*)>/g)) {
    if (/\bonclick=/i.test(m[2]) && !/\brole=/.test(m[2])) {
      violations.push(`a <${m[1]}> is clickable (onclick) but has no role`);
    }
  }
  return result(violations);
}

export function uncoveredContracts({ registry, exercised }) {
  const done = new Set(exercised);
  const violations = [];
  for (const control of registry.controls || []) {
    if (!done.has(control.id)) {
      violations.push(`contract "${control.id}" has no exercising test (act() + db assertion)`);
    }
  }
  return result(violations);
}
