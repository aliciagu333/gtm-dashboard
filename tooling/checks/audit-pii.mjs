// DB-97, D564: audit rows are never rewritten (the hash chain covers subject and detail), so an
// erasure cannot scrub them. Every audit writer may therefore hold only opaque ids and salted
// hashes, never a person's name, email, domain or a message body. This check reads every
// auditAppend(...) call and every SQL `audit_append(` call's parameter list and reports one that
// passes a name, email, domain, address, quote or body.
import path from "node:path";
import { walk, read, lineOf, result, stripCode } from "./_util.mjs";

const PII_FIELD = /\.\s*(email|name|full_name|first_name|last_name|person_name|body|body_text|bodyText|snippet|domain|domain_norm|quote|claim_text|address|toAddress|fromAddress)\b/;
const PII_BARE = /(?<![.\w$])(email|name|body|bodyText|snippet|domain|address|quote)\b(?!\s*:)/;

/** The text of a balanced (...) or [...] starting at `open` in already-stripped code. */
function balanced(code, open) {
  const pairs = { "(": ")", "[": "]", "{": "}" };
  const stack = [];
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return code.slice(open, i + 1);
    }
  }
  return code.slice(open);
}

function check(raw, code, file, violations) {
  const report = (idx, what) => violations.push(`${file}:${lineOf(raw, idx)}: audit row may carry ${what}; audit writers hold only opaque ids and salted hashes (D564)`);
  const scan = (idx, rawExtract) => {
    // An action's own name (runAction's spec.name) is a fixed label like "dsr.log", not a person.
    const extract = rawExtract.replace(/\bspec\.name\b/g, "spec");
    const m = PII_FIELD.exec(extract) || PII_BARE.exec(extract);
    if (m) report(idx, `"${m[0].replace(/^\.\s*/, "")}"`);
  };
  for (const m of raw.matchAll(/\bauditAppend\s*\(/g)) {
    if (code.slice(m.index, m.index + 11) !== "auditAppend") continue; // inside a string or comment
    if (/function\s+$/.test(code.slice(Math.max(0, m.index - 20), m.index))) continue; // its definition
    scan(m.index, balanced(code, m.index + m[0].length - 1).slice(1));
  }
  for (const m of raw.matchAll(/audit_append\s*\(/g)) {
    if (code.slice(m.index, m.index + 12) === "audit_append") continue; // real code, not SQL text
    // The SQL text ends, then a comma, then the parameter array.
    const after = m.index + m[0].length;
    const bracket = code.indexOf("[", after);
    if (bracket < 0) continue;
    const between = code.slice(after, bracket);
    if (!/^[^A-Za-z0-9_$()[\]{}]*$/.test(between.replace(/\s/g, " "))) continue; // no parameter array follows
    scan(m.index, balanced(code, bracket));
  }
}

/** { root, paths? } -> { ok, violations }. Default: every .ts/.tsx file under src/. */
export function scanAuditWriters({ root, paths } = {}) {
  const base = root || process.cwd();
  const targets = paths && paths.length ? paths : [path.join(base, "src")];
  const violations = [];
  for (const file of walk(targets, { exts: [".ts", ".tsx"] })) {
    if (file.endsWith(path.join("src", "lib", "db", "migrations.ts"))) continue; // the SQL definition itself
    const raw = read(file);
    check(raw, stripCode(raw), path.relative(base, file) || file, violations);
  }
  return result(violations);
}
