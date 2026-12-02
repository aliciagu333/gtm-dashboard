// CC-16 (exact pins), CC-18 (single lockfile), SEC-25 (pnpm supply-chain policy).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { result } from "./_util.mjs";

const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const DEP_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

export function checkExactPins(pkgJsonPath) {
  const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
  const violations = [];
  for (const section of DEP_SECTIONS) {
    for (const [name, version] of Object.entries(pkg[section] || {})) {
      if (typeof version !== "string" || !EXACT.test(version)) {
        violations.push(`${section}.${name}: "${version}" is not an exact version pin`);
      }
    }
  }
  return result(violations);
}

export function checkSingleLockfile({ root, extraRoots = [] }) {
  const forbidden = ["package-lock.json", "yarn.lock", "npm-shrinkwrap.json"];
  const violations = [];
  for (const dir of [root, ...extraRoots]) {
    for (const f of forbidden) {
      if (existsSync(path.join(dir, f))) {
        violations.push(`${path.join(dir, f)}: a non-pnpm lockfile (only pnpm-lock.yaml is allowed)`);
      }
    }
  }
  if (!existsSync(path.join(root, "pnpm-lock.yaml"))) {
    violations.push(`${root}: pnpm-lock.yaml is missing`);
  }
  return result(violations);
}

export function checkSupplyChainPolicy(input) {
  const text = typeof input === "string" ? readFileSync(input, "utf8") : input.text;
  const violations = [];
  const age = text.match(/minimumReleaseAge:\s*(\d+)/);
  if (!age) violations.push("pnpm-workspace.yaml: missing minimumReleaseAge");
  else if (Number(age[1]) < 1440) violations.push(`minimumReleaseAge ${age[1]} < 1440`);
  if (!/onlyBuiltDependencies:/.test(text)) {
    violations.push("pnpm-workspace.yaml: missing onlyBuiltDependencies allowlist");
  }
  return result(violations);
}
