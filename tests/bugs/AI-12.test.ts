// AI-12: model IDs live only in the registry; none is retired or retiring within 30 days,
// and banned sampling params (temperature/top_p/top_k/budget_tokens) never appear in the
// model-client source.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkRegistry, MODEL_REGISTRY, BANNED_PARAMS } from "@/lib/ai/registry";

const NOW = Date.parse("2026-12-06T00:00:00.000Z");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("AI-12 registry has no retired/retiring model and no banned params", () => {
  it("no registered model is retired or retiring within 30 days", () => {
    expect(checkRegistry(NOW, MODEL_REGISTRY)).toEqual([]);
  });

  it("the model-client source names no banned sampling param", () => {
    const dir = path.join(ROOT, "src", "lib", "ai");
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".ts")) : [];
    for (const f of files) {
      const src = readFileSync(path.join(dir, f), "utf8");
      for (const param of BANNED_PARAMS) {
        expect(src.includes(`${param}:`), `${f} uses banned param ${param}`).toBe(false);
      }
    }
  });
});
