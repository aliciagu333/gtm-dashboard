import { describe, expect, it } from "vitest";
import { scanFocusedTests } from "../../tooling/checks/focused-tests.mjs";
import { scanTrivialTests } from "../../tooling/checks/trivial-tests.mjs";
import { scanTodoStubs } from "../../tooling/checks/todo-stubs.mjs";
import { checkSpecTags } from "../../tooling/checks/spec-tags.mjs";
import { fixture, ROOT } from "../support/helpers";

describe("verify:fast lint gates", () => {
  // @spec: prompts/BP-00a-build-rails.md "(CC-05, CC-26)"
  it("fails on a planted .only/.skip or expect(true)", () => {
    expect(scanFocusedTests([fixture("focused-test.ts")]).ok).toBe(false);
    expect(scanTrivialTests([fixture("trivial-test.ts")]).ok).toBe(false);
  });

  // @spec: prompts/BP-00a-build-rails.md "(CC-12)"
  it("fails on a planted TODO/FIXME/not-implemented in src", () => {
    expect(scanTodoStubs([fixture("todo-stub.ts")]).ok).toBe(false);
  });

  // @spec: prompts/BP-00a-build-rails.md "an acceptance test without an `@spec:` tag"
  it("fails on an acceptance test without an @spec tag (CC-34)", () => {
    expect(checkSpecTags({ paths: [fixture("untagged-acceptance.test.ts")], root: ROOT }).ok).toBe(false);
  });
});
