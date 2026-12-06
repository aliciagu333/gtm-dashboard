// BR-2: every interactive control carries a unique data-contract; no clickable
// element lacks a role; every registry contract id is exercised by a test, and
// every contract rendered in the source is tracked in the registry.
import path from "node:path";
import { result, walk, read } from "./_util.mjs";

// A contract id is an upper-case segment followed by one or more dotted lower-case
// segments: SHELL.rail.today, CMP.disclosure.sequence, DATA.backup_now, AUTH.google.
const CONTRACT_ID = "[A-Z][A-Z0-9]*(?:\\.[a-z][a-z0-9_]*)+";
const QUOTED_CONTRACT = new RegExp(`["'\`](${CONTRACT_ID})["'\`]`, "g");
const CTL_TAG = new RegExp(`@ctl:(${CONTRACT_ID})`, "g");

/** Every contract id rendered as a string literal anywhere in src (tracked controls). */
export function collectSourceContracts({ root }) {
  const found = new Set();
  for (const f of walk([path.join(root, "src")], { exts: [".ts", ".tsx"] })) {
    const text = read(f);
    for (const m of text.matchAll(QUOTED_CONTRACT)) found.add(m[1]);
  }
  return found;
}

/** Every contract id exercised by an e2e spec via an `@ctl:<id>` tag. */
export function collectCtlTags({ root }) {
  const found = new Set();
  for (const f of walk([path.join(root, "tests", "e2e")], { exts: [".ts"] })) {
    const text = read(f);
    for (const m of text.matchAll(CTL_TAG)) found.add(m[1]);
  }
  return found;
}

/**
 * The control-inventory report (BR-2, activated at BP-02). 0 untracked (every rendered
 * contract is in the registry), 0 uncovered (every registry id has an @ctl test) and 0
 * missing (every registry id is actually rendered somewhere in the source).
 */
export function inventoryReport({ root, registry }) {
  const ids = (registry.controls || []).map((c) => c.id);
  const inRegistry = new Set(ids);
  const source = collectSourceContracts({ root });
  const tagged = collectCtlTags({ root });

  const untracked = [...source].filter((id) => !inRegistry.has(id)).sort();
  const uncovered = ids.filter((id) => !tagged.has(id)).sort();
  const missingInSource = ids.filter((id) => !source.has(id)).sort();
  const violations = [
    ...untracked.map((id) => `untracked control in source (not in registry): ${id}`),
    ...uncovered.map((id) => `registry control with no @ctl test: ${id}`),
    ...missingInSource.map((id) => `registry control never rendered in source: ${id}`),
  ];
  return { ok: violations.length === 0, untracked, uncovered, missingInSource, violations };
}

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
