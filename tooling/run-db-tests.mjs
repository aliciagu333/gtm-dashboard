// Database rung harness (PGlite). The database rung activates at BP-01a; until
// then there are no tests/db/*.test.mjs and this reports "not applicable yet".
import { walk } from "./checks/_util.mjs";
import path from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const files = walk(path.join(root, "tests", "db"), { exts: [".test.mjs", ".test.ts"] });
if (files.length === 0) {
  console.log("database rung: not applicable yet (no tests/db) — activates at BP-01a");
  process.exit(0);
}
// BP-01a will run these against PGlite via node --test. For now, nothing to run.
console.log(`database rung: ${files.length} file(s) found`);
