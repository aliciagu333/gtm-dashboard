// AI-57: a regression gate and a canary on every model or prompt change. CI can't call a live
// model, so the gate reads the diff: a changed prompt file or model ID needs a matching live-result
// file or a pending-live entry (D552); the eval rung runs in verify:full and its drop blocks merge.
//
// Module API this test fixes for the builder:
//   @/lib/evals/gate
//     changedPromptsAndModels(diffFiles: { path, before: string | null, after: string | null }[])
//       -> { file, kind: "prompt" | "model", newHash }[]
//       (prompt files under src/lib/agents/prompts/, model IDs in src/lib/ai/registry.ts)
//     promptChangeGate({ changed, liveResults, pendingLive }) -> { ok, unverified, missing }
import { describe, it, expect } from "vitest";
import path from "node:path";
import { ROOT, readJson } from "../support/evals";
import { changedPromptsAndModels, promptChangeGate } from "@/lib/evals/gate";

describe("AI-57 prompt or model change without a live result is blocked", () => {
  it("a diff that edits a prompt file is detected with the new file's hash", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Prompts are versioned files. A change triggers the golden-set eval"
    const changed = changedPromptsAndModels([
      { path: "src/lib/agents/prompts/writer.md", before: "Write a short email.", after: "Write a short, warm email." },
      { path: "src/app/page.tsx", before: "a", after: "b" },
    ]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ file: "src/lib/agents/prompts/writer.md", kind: "prompt" });
    expect(changed[0].newHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("a diff that swaps a model ID in the registry is detected as a model change", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "a diff that changes a prompt file or model ID"
    const changed = changedPromptsAndModels([
      { path: "src/lib/ai/registry.ts", before: 'id: "claude-sonnet-5-5"', after: 'id: "claude-sonnet-5-6"' },
    ]);
    expect(changed.map((c) => c.kind)).toEqual(["model"]);
  });

  it("CI fails without a matching live-result file or pending-live entry", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "CI: changing a prompt file or model ID without a matching live-result file or a pending-live entry fails"
    const changed = changedPromptsAndModels([{ path: "src/lib/agents/prompts/triage.md", before: "x", after: "y" }]);
    expect(promptChangeGate({ changed, liveResults: [], pendingLive: [] }).ok).toBe(false);
    expect(promptChangeGate({ changed, liveResults: [], pendingLive: [{ hash: changed[0].newHash }] })).toEqual({
      ok: true,
      unverified: [changed[0].newHash],
      missing: [],
    });
  });

  it("the eval rung runs in verify:full, switched on by BP-20", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "CI: the eval rung in `verify:full`; merges blocked on regression"
    const rungs = readJson<{ rungs: { name: string; modes: string[]; activatedBy?: string }[] }>(path.join(ROOT, "tooling", "rungs.json")).rungs;
    const evals = rungs.find((r) => r.name === "evals");
    expect(evals).toBeDefined();
    expect(evals!.modes).toContain("full");
    expect(evals!.activatedBy).toBe("BP-20");
  });
});
