// BR-4: ban "Stryker disable" comments that would hide a surviving mutant.
import { walk, read, lineOf, result } from "./_util.mjs";

export function scanStrykerDisable(paths) {
  const violations = [];
  const re = /Stryker\s+disable/gi;
  for (const file of walk(paths, { exts: [".ts", ".tsx", ".mts", ".js", ".mjs"] })) {
    const text = read(file);
    let m;
    while ((m = re.exec(text))) {
      violations.push(`${file}:${lineOf(text, m.index)}: Stryker disable comment`);
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  runCli(scanStrykerDisable);
}
