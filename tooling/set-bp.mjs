// `pnpm verify:set-bp BP-NN` records the prompt in progress in .verify/current_bp
// (read by the Stop hook and the execute-build-prompt skill). Runs as a node
// subprocess, so it may write .verify (which Claude's own tools cannot).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const bp = process.argv[2];
if (!bp || !/^BP-[0-9a-z]+$/.test(bp)) {
  console.error("usage: pnpm verify:set-bp BP-NN");
  process.exit(1);
}
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const dir = path.join(root, ".verify");
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, "current_bp"), bp);
console.log(`current_bp = ${bp}`);
