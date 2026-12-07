// BR-2: every interactive control carries a unique data-contract; no clickable element lacks a
// role; every Tier 1 contract id is exercised by a test and tracked in the registry. Two-tier
// testing (D195): Tier 2 controls need no registry row and no per-control test — the
// founder-journey e2e covers them (docs/TESTING_TIERS.md).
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
 * Is this control in the Tier 1 safety core (two-tier testing, D195, docs/TESTING_TIERS.md)?
 * Fails closed: a control is Tier 2 ONLY when the registry says `"tier": 2` for it, or its id
 * matches one of `tier2Patterns` (an allow-list of ordinary screen controls) and none of
 * `tier1Patterns` (Tier 1 exceptions inside a Tier 2 prefix, e.g. SETTINGS.cost.*). Every other
 * id — including any new prefix a later prompt invents (DECK, REPLY, LI ...) — is Tier 1, so it
 * needs a registry row and an @ctl e2e. Adding a tier2 pattern needs a D# and the reviewer's check.
 */
export function tier1Matcher(registry) {
  const toRe = (list) => (Array.isArray(list) ? list.map((p) => new RegExp(p)) : []);
  const t1 = toRe(registry.tier1Patterns);
  const t2 = toRe(registry.tier2Patterns);
  const explicit = new Map((registry.controls || []).map((c) => [c.id, c.tier]));
  return (id) => {
    if (explicit.get(id) === 1) return true;
    if (explicit.get(id) === 2) return false;
    if (t1.some((re) => re.test(id))) return true;
    return !t2.some((re) => re.test(id));
  };
}

/**
 * The control-inventory report (BR-2, activated at BP-02; scoped to Tier 1 by D195).
 * 0 untracked Tier 1 controls (every rendered Tier 1 contract is in the registry), 0 uncovered
 * (every Tier 1 registry id has an @ctl test) and 0 missing (every registry id, either tier, is
 * actually rendered somewhere in the source — that catches a stale registry and costs no tests).
 * Tier 2 controls rendered in the source but absent from the registry are reported as `tier2`,
 * never as a violation.
 */
export function inventoryReport({ root, registry }) {
  const ids = (registry.controls || []).map((c) => c.id);
  const inRegistry = new Set(ids);
  const source = collectSourceContracts({ root });
  const tagged = collectCtlTags({ root });
  const isTier1 = tier1Matcher(registry);

  const untracked = [...source].filter((id) => !inRegistry.has(id) && isTier1(id)).sort();
  const tier2 = [...source].filter((id) => !inRegistry.has(id) && !isTier1(id)).sort();
  const uncovered = ids.filter((id) => isTier1(id) && !tagged.has(id)).sort();
  const missingInSource = ids.filter((id) => !source.has(id)).sort();
  const violations = [
    ...untracked.map((id) => `untracked Tier 1 control in source (not in registry): ${id}`),
    ...uncovered.map((id) => `Tier 1 registry control with no @ctl test: ${id}`),
    ...missingInSource.map((id) => `registry control never rendered in source: ${id}`),
  ];
  return { ok: violations.length === 0, untracked, uncovered, missingInSource, tier2, violations };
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
