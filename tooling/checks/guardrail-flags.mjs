// D622 (F-S9-01): no environment variable or config key may turn a guardrail off. This reports
// any code that reads a DISABLE_* / *_OFF / SKIP_* style flag from process.env, and any JSON config
// that sets a guardrail key to false or carries a DISABLE_* key.
import path from "node:path";
import { walk, read, lineOf, result, stripCode } from "./_util.mjs";

const GUARDRAILS = ["owner_approval", "suppression", "daily_cap", "opt_out_footer", "reply_stop", "kill_switch", "untrusted_text_quarantine", "spending_cap"];
const ENV_FLAG = /process\.env(?:\.|\[\s*["'`])\s*((?:DISABLE|SKIP|BYPASS|NO)_[A-Z0-9_]+|[A-Z0-9_]*GUARDRAILS?_OFF|[A-Z0-9_]+_OFF)\b/g;
const JSON_KEY = new RegExp(`"(${GUARDRAILS.join("|")})"\\s*:\\s*false|"(?:DISABLE|SKIP|BYPASS)_[A-Z0-9_]+"\\s*:`, "g");

/** { root, paths? } -> { ok, violations }. Default: src/, tooling/ (not rail fixtures), and root config files. */
export function scanGuardrailFlags({ root, paths } = {}) {
  const base = root || process.cwd();
  const targets = paths && paths.length ? paths : [path.join(base, "src"), path.join(base, "tooling"), path.join(base, "public")];
  const violations = [];
  const fixtures = path.join(base, "tooling", "rail-fixtures") + path.sep;
  for (const file of walk(targets, { exts: [".ts", ".tsx", ".mjs", ".js", ".json"] })) {
    if (!paths && file.startsWith(fixtures)) continue; // planted violations, checked by name
    if (file === path.join(base, "tooling", "checks", "guardrail-flags.mjs")) continue;
    const raw = read(file);
    const rel = path.relative(base, file) || file;
    if (file.endsWith(".json")) {
      for (const m of raw.matchAll(JSON_KEY)) violations.push(`${rel}:${lineOf(raw, m.index)}: a config key that turns a guardrail off (${m[0]}); guardrails are always on (D622)`);
      continue;
    }
    const code = stripCode(raw);
    for (const m of raw.matchAll(ENV_FLAG)) {
      if (code.slice(m.index, m.index + 11) !== "process.env") continue; // inside a string or comment
      violations.push(`${rel}:${lineOf(raw, m.index)}: reads ${m[1]}, an environment flag that could turn a guardrail off (D622)`);
    }
  }
  return result(violations);
}
