// CC-12: TODO/FIXME/"not implemented" stubs in shipped code must be rejected.
import { describe, expect, it } from "vitest";
import { scanTodoStubs } from "../../tooling/checks/todo-stubs.mjs";
import { fixture } from "../support/helpers";

describe("CC-12 TODO/stub ban", () => {
  it("flags TODO, FIXME and a not-implemented throw", () => {
    const r = scanTodoStubs([fixture("todo-stub.ts")]);
    expect(r.ok).toBe(false);
    const text = r.violations.join("\n");
    expect(text).toMatch(/TODO|FIXME|not implemented/i);
  });

  it("passes clean source", () => {
    const r = scanTodoStubs([fixture("..", "..", "src", "lib", "clock.ts")]);
    expect(r.ok).toBe(true);
  });
});
