// CC-05: ban tests that pass trivially — a bare expect(true)/expect(false), or a
// test() / it() whose body contains no assertion at all.
import { walk, read, lineOf, result, stripCode } from "./_util.mjs";

function callbackBodies(text) {
  const bodies = [];
  // A method call such as /re/.test(x) is not a test (D351).
  const re = /(?<![.\w])(it|test)\s*\(/g;
  let m;
  while ((m = re.exec(text))) {
    const arrow = text.indexOf("=>", m.index);
    if (arrow === -1) continue;
    const brace = text.indexOf("{", arrow);
    if (brace === -1 || brace - arrow > 8) continue; // must be the arrow body
    let depth = 0;
    let i = brace;
    for (; i < text.length; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}" && --depth === 0) {
        i++;
        break;
      }
    }
    bodies.push({ index: m.index, body: text.slice(brace, i) });
  }
  return bodies;
}

export function scanTrivialTests(paths) {
  const violations = [];
  for (const file of walk(paths, { exts: [".ts", ".tsx", ".mts", ".js", ".mjs"] })) {
    const text = stripCode(read(file));
    let m;
    const bare = /expect\(\s*(?:true|false)\s*\)/g;
    while ((m = bare.exec(text))) {
      violations.push(`${file}:${lineOf(text, m.index)}: trivial assertion expect(true/false)`);
    }
    for (const { index, body } of callbackBodies(text)) {
      if (!/\bexpect\s*\(|\bassert\b|toThrow|\.rejects|\.resolves/.test(body)) {
        violations.push(`${file}:${lineOf(text, index)}: test has no assertion`);
      }
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  runCli(scanTrivialTests);
}
