// JOB-04 (re-tested here): the idempotency key is deterministic (hash of kind+workspace+
// payload), never a random UUID, so retries dedupe.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { jobKey } from "@/lib/jobs/queue";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("JOB-04 idempotency key is deterministic, not random", () => {
  it("is stable for the same inputs and order-independent on payload keys", () => {
    expect(jobKey("send", "ws", { a: 1, b: 2 })).toEqual(jobKey("send", "ws", { b: 2, a: 1 }));
    expect(jobKey("send", "ws", { a: 1 })).not.toEqual(jobKey("send", "ws", { a: 2 }));
  });

  it("the queue does not build the key from randomUUID", () => {
    const src = readFileSync(path.join(ROOT, "src", "lib", "jobs", "queue.ts"), "utf8");
    // randomUUID may be used for row ids, but never inside jobKey.
    const keyFn = src.slice(src.indexOf("function jobKey"), src.indexOf("function jobKey") + 500);
    expect(keyFn.toLowerCase()).not.toContain("randomuuid");
    expect(keyFn.toLowerCase()).not.toContain("math.random");
  });
});
