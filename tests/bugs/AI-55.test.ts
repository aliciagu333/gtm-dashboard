// AI-55: stale cassettes or secrets in fixtures. Cassettes are scrubbed on record (keys and
// email addresses), keyed by prompt, model and input hash, carry their record date and kind, and
// nothing under the fixture and eval folders holds a secret or a real-looking address.
//
// Module API this test fixes for the builder:
//   @/lib/evals/cassette  scrubForRecord(text) -> text with API keys and email addresses replaced
//                         (addresses on reserved example domains are kept: example.com/.org/.net, *.example, *.test)
//                         loadCassettes(set) -> cassette objects from tests/evals/<set>/cassettes/
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { EVALS_DIR, ROOT, readJson } from "../support/evals";
import { scrubForRecord, loadCassettes, cassetteKey } from "@/lib/evals/cassette";
import { scanSecrets } from "../../tooling/checks/secret-scan.mjs";

const RESERVED = /@(?:[a-z0-9-]+\.)*(?:example\.(?:com|org|net)|example|test|invalid)$/i;
const walk = (d: string): string[] =>
  existsSync(d) ? readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : [path.join(d, f)])) : [];

describe("AI-55 cassettes are scrubbed and fresh; fixtures hold no secrets", () => {
  it("scrub on record removes API keys and real email addresses, keeps reserved example addresses", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Scrub on record (keys, emails)"
    const fakeKey = "sk-" + "ant-" + "a".repeat(24);
    const out = scrubForRecord(`key ${fakeKey} from jane.doe@realcorp.io, cc ops@acme.example and ana@example.com`);
    expect(out).not.toContain(fakeKey);
    expect(out).not.toContain("jane.doe@realcorp.io");
    expect(out).toContain("ops@acme.example");
    expect(out).toContain("ana@example.com");
    expect(scrubForRecord(out)).toBe(out);
  });

  it("the secret scan of tests/evals and tests/fixtures is clean", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Secret scan on `fixtures/`"
    const r = scanSecrets({ paths: [path.join(ROOT, "tests", "evals"), path.join(ROOT, "tests", "fixtures")] });
    expect(r.violations).toEqual([]);
  });

  it("every email address in the eval sets is on a reserved example domain (synthetic prospects only)", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Use synthetic prospects only"
    const bad: string[] = [];
    for (const f of walk(EVALS_DIR)) {
      for (const m of readFileSync(f, "utf8").match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []) {
        if (!RESERVED.test(m)) bad.push(`${path.relative(ROOT, f)}: ${m}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("every stored cassette is keyed by its own prompt version, model and input, and says live or authored", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "cassettes are keyed by a hash of prompt version, model ID and input and record whether they were `live` or `authored`"
    const sets = readJson<{ sets: { set: string }[] }>(path.join(EVALS_DIR, "registry.json")).sets;
    let n = 0;
    for (const { set } of sets) {
      for (const c of loadCassettes(set)) {
        n++;
        expect(["live", "authored"], `${set}/${c.key}`).toContain(c.kind);
        expect(c.key).toBe(cassetteKey({ promptVersion: c.promptVersion, modelId: c.modelId, input: c.input }));
        expect(Number.isFinite(Date.parse(c.recordedAt)), `${set}/${c.key} recordedAt`).toBe(true);
      }
    }
    expect(n, "the authored first set exists").toBeGreaterThan(0);
  });
});
