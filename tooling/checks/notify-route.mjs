// D563, D116: notify() (src/lib/notify/) is the only way to raise an alert. It filters to the six
// real-time types, sends everything else to the daily digest, and addresses only the signed-in
// founder. This check reports any other file that writes the notification outbox directly
// (an insert into notifications_outbox outside src/lib/notify/).
import path from "node:path";
import { walk, read, lineOf, result } from "./_util.mjs";

const DIRECT_WRITE = /insert\s+into\s+notifications_outbox\b/gi;

/** { root, paths? } -> { ok, violations }. Default: every .ts/.tsx file under src/. */
export function scanNotifyRoutes({ root, paths } = {}) {
  const base = root || process.cwd();
  const targets = paths && paths.length ? paths : [path.join(base, "src")];
  const allowed = path.join(base, "src", "lib", "notify") + path.sep;
  const violations = [];
  for (const file of walk(targets, { exts: [".ts", ".tsx"] })) {
    if (file.startsWith(allowed)) continue;
    if (file.endsWith(path.join("src", "lib", "db", "migrations.ts"))) continue; // the table's definition
    const raw = read(file);
    for (const m of raw.matchAll(DIRECT_WRITE)) {
      violations.push(`${path.relative(base, file) || file}:${lineOf(raw, m.index)}: writes the notification outbox directly; raise alerts only through notify() (D563)`);
    }
  }
  return result(violations);
}
