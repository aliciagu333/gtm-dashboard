import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scanControls, uncoveredContracts } from "../../tooling/checks/control-inventory.mjs";
import { fixture } from "../support/helpers";

describe("BR-2 control inventory", () => {
  // @spec: prompts/BP-00a-build-rails.md "a page with a button lacking `data-contract`"
  it("fails a page with a button lacking data-contract or a clickable element with no role", () => {
    const html = readFileSync(fixture("page-missing-contract.html"), "utf8");
    const r = scanControls({ html });
    expect(r.ok).toBe(false);
    const text = r.violations.join("\n");
    expect(text).toMatch(/data-contract/);
  });

  // @spec: prompts/BP-00a-build-rails.md "or a registry contract ID with no tagged test When the control inventory runs Then it fails and names the control"
  it("fails a registry contract id that has no exercising test", () => {
    const r = uncoveredContracts({
      registry: { controls: [{ id: "queue.approve" }, { id: "queue.pause" }] },
      exercised: ["queue.approve"],
    });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/queue\.pause/);
  });
});
