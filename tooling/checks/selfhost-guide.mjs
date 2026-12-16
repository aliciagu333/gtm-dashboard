// D622 (F-S9-01): the self-host guide cannot drift. CI checks out a fresh clone into an empty
// directory and runs the guide's own fenced ```selfhost blocks, in order, with fakes and no
// secrets: install, build, serve out/ and the smoke check.
// CLI: node tooling/checks/selfhost-guide.mjs docs/SELF_HOST.md   (runs the blocks with bash -e)
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

/** The bodies of every ```selfhost fenced block, in order. */
export function extractSelfhostBlocks(markdown) {
  const out = [];
  const re = /^```selfhost[^\n]*\n([\s\S]*?)^```/gm;
  let m;
  while ((m = re.exec(markdown))) out.push(m[1].trimEnd());
  return out;
}

if (import.meta.main) {
  const file = process.argv[2] || "docs/SELF_HOST.md";
  const blocks = extractSelfhostBlocks(readFileSync(file, "utf8"));
  if (blocks.length === 0) {
    console.error(`${file} has no selfhost blocks`);
    process.exit(1);
  }
  for (const [i, b] of blocks.entries()) {
    console.log(`\n--- selfhost block ${i + 1}/${blocks.length} ---\n${b}\n`);
    const r = spawnSync("bash", ["-euo", "pipefail", "-c", b], { stdio: "inherit" });
    if (r.status !== 0) {
      console.error(`::error title=Self-host guide::block ${i + 1} of ${file} failed (exit ${r.status})`);
      process.exit(r.status || 1);
    }
  }
  console.log(`All ${blocks.length} selfhost blocks of ${file} passed.`);
}
