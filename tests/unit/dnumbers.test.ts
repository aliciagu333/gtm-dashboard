import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

// D177: D# numbering with fixed per-prompt blocks (scripts/dnumbers.py, used by validate_context.py).
const SCRIPTS = path.resolve(__dirname, "../../scripts");
function problems(nums: number[], blocks: string[]): string[] {
  const queue = JSON.stringify({ prompts: blocks.map((b, i) => ({ id: `BP-${i}`, d_block: b })) });
  const code = `import sys, json; sys.path.insert(0, ${JSON.stringify(SCRIPTS)}); from dnumbers import *; print(json.dumps(decision_number_problems(${JSON.stringify(nums)}, reserved_numbers(${JSON.stringify(queue)}))))`;
  const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as string[];
}
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("D# numbering with per-prompt blocks (D177)", () => {
  it("allows a builder to use the first number of its block while the shared pool is still short", () => {
    expect(problems([...upTo(177), 300], ["D300-D309", "D310-D319"])).toEqual([]);
  });
  it("allows unused numbers inside a block and shared numbers after the last block", () => {
    const shared = [...upTo(299), 320, 321];
    expect(problems([...shared, 300, 301, 312], ["D300-D309", "D310-D319"])).toEqual([]);
  });
  it("fails a gap in the shared sequence", () => {
    expect(problems([...upTo(176), 178], ["D300-D309"])[0]).toMatch(/not consecutive/);
  });
  it("fails a shared number that skips past a block without filling the pool first", () => {
    expect(problems([...upTo(177), 320], ["D300-D309", "D310-D319"])[0]).toMatch(/not consecutive/);
  });
  it("fails duplicates, inside or outside a block", () => {
    expect(problems([...upTo(5), 5], [])[0]).toMatch(/duplicate/);
    expect(problems([...upTo(5), 300, 300], ["D300-D309"])[0]).toMatch(/duplicate/);
  });
  it("with no blocks, requires plain 1..N", () => {
    expect(problems(upTo(10), [])).toEqual([]);
    expect(problems([1, 2, 4], [])[0]).toMatch(/not consecutive/);
  });
});
