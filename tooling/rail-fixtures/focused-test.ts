// VIOLATION (CC-26): committed focused/skipped tests.
import { describe, it, test } from "vitest";

describe.only("focused suite", () => {
  it.only("only this one runs", () => {});
  it.skip("quietly skipped", () => {});
  test.todo("todo test");
});
