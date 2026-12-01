// CC-36: structural comparison. Returns the key paths present in `expected` (a
// recorded real response) that `actual` (a fake's output) fails to reproduce.
export function missingPaths(expected, actual, prefix = "") {
  const out = [];
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      out.push(`${prefix} (expected array)`);
      return out;
    }
    if (expected.length) {
      if (actual.length === 0) out.push(`${prefix}[0] (missing)`);
      else out.push(...missingPaths(expected[0], actual[0], `${prefix}[0]`));
    }
  } else if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object") {
      out.push(`${prefix} (expected object)`);
      return out;
    }
    for (const key of Object.keys(expected)) {
      const p = prefix ? `${prefix}.${key}` : key;
      if (!(key in actual)) out.push(p);
      else out.push(...missingPaths(expected[key], actual[key], p));
    }
  } else {
    if (actual === undefined) out.push(prefix);
    else if (expected !== null && typeof actual !== typeof expected) out.push(`${prefix} (type)`);
  }
  return out;
}
