// BP-24 (F-S1-14, D573): writes src/lib/tips/library.data.json from docs/content/TIPS.md and
// docs/content/tips-hidden.json. Run `pnpm tips:gen` after editing either file;
// tests/unit/tips.test.ts fails while the generated file is out of date.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, readTips, readHidden } from "./parse.mjs";

const hidden = new Set(readHidden());
const tips = readTips().map((t) => ({ ...t, hidden: hidden.has(t.id) }));
// JSON, not TypeScript: tip text is data, never code (and code scans stay about code).
const out = JSON.stringify(tips, null, 2) + "\n";
writeFileSync(path.join(ROOT, "src", "lib", "tips", "library.data.json"), out);
console.log(`tips:gen wrote ${tips.length} tips (${hidden.size} hidden)`);
