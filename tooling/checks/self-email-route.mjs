// BP-09 (D116 as amended by D118, BR-6): email-to-self has one code path. Only src/lib/notify/
// may call or import sendEmailToSelf; a second route (a digest "to contacts", a helper that wraps
// it) fails this check. The sender itself refuses any recipient but the signed-in founder.
import path from "node:path";
import { walk, read, lineOf, result } from "./_util.mjs";

const USE = /\bsendEmailToSelf\b/g;
const HOME = `${path.sep}src${path.sep}lib${path.sep}notify${path.sep}`;

export function scanSelfEmailRoutes({ root, paths } = {}) {
  const base = root ?? process.cwd();
  const files = walk(paths ?? [path.join(base, "src")], { exts: [".ts", ".tsx", ".mts", ".js", ".mjs"] });
  const violations = [];
  for (const file of files) {
    if (path.resolve(file).includes(HOME)) continue;
    const text = read(file);
    let m;
    USE.lastIndex = 0;
    while ((m = USE.exec(text))) {
      violations.push(`${path.relative(base, file)}:${lineOf(text, m.index)} reaches email-to-self outside src/lib/notify/ (D116: one route, founder only)`);
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  runCli(() => scanSelfEmailRoutes({ root: process.cwd() }));
}
