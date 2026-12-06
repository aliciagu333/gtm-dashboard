// AI-14: aliases (auto-moving model names) are not allowed in the registry; only pinned IDs.
import { describe, expect, it } from "vitest";
import { isAlias, checkRegistry, MODEL_REGISTRY } from "@/lib/ai/registry";

const NOW = Date.parse("2026-12-06T00:00:00.000Z");

describe("AI-14 the registry pins IDs and bans aliases", () => {
  it("every registered model id is a pinned id, not an alias", () => {
    for (const m of MODEL_REGISTRY) expect(isAlias(m.id)).toBe(false);
  });

  it("recognises auto-moving aliases", () => {
    expect(isAlias("claude-opus-latest")).toBe(true);
    expect(isAlias("claude-haiku-latest")).toBe(true);
  });

  it("checkRegistry flags a planted alias", () => {
    const withAlias = [{ ...MODEL_REGISTRY[0], id: "claude-haiku-latest" }, ...MODEL_REGISTRY.slice(1)];
    const problems = checkRegistry(NOW, withAlias);
    expect(problems.some((p) => p.reason === "alias")).toBe(true);
  });
});
