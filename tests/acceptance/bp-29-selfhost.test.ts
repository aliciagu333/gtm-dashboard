// BP-29 acceptance: self-host from the docs alone (F-S9-01, D622, R37). The guide's own fenced
// `selfhost` shell blocks are what CI runs in an empty directory, so the guide cannot drift; the
// default config has every guardrail on and nothing can turn one off.
//
// Seams (D624): tooling/checks/selfhost-guide.mjs extractSelfhostBlocks(markdown) -> string[];
// tooling/checks/guardrail-flags.mjs scanGuardrailFlags({ root, paths? }) -> { ok, violations };
// @/lib/config/guardrails GUARDRAIL_DEFAULTS, readGuardrailConfig({ env, config? }).
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT, fixture } from "../support/helpers";
import { extractSelfhostBlocks } from "../../tooling/checks/selfhost-guide.mjs";
import { scanGuardrailFlags } from "../../tooling/checks/guardrail-flags.mjs";
import { GUARDRAIL_DEFAULTS, readGuardrailConfig } from "@/lib/config/guardrails";

const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

describe("self-host from the docs alone (F-S9-01, D622)", () => {
  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given a fresh clone in CI Then it builds and passes the smoke suite from the docs only, with every guardrail on in the default config and no paid service needed (F-S9-01, R37)."
  it("SELF_HOST.md has runnable selfhost blocks (install, build, serve, smoke) with no card, secret or custom domain", () => {
    expect(existsSync(path.join(ROOT, "docs/SELF_HOST.md"))).toBe(true);
    const guide = read("docs/SELF_HOST.md");
    const blocks: string[] = extractSelfhostBlocks(guide);
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    const all = blocks.join("\n");
    expect(all).toMatch(/pnpm install --frozen-lockfile/);
    expect(all).toMatch(/pnpm build/);
    expect(all).toMatch(/smoke/);
    expect(all).not.toMatch(/sk-ant|AIza|stripe|card|password/i);
    expect(guide).toMatch(/pages\.dev/);
    expect(guide).toMatch(/Testing/);
    expect(guide).toMatch(/authori[sz]ed (JavaScript )?origins/i);
    expect(guide).toMatch(/own (AI|Anthropic) key/i);
    expect(guide).not.toMatch(/custom domain (is )?required/i);
    // One deploy document (D622): the guide links BP-09b's runbook rather than repeating it.
    // D625: BP-09b's runbook lives at docs/ops/RUNBOOK.md, so the path may have a sub-folder.
    expect(guide).toMatch(/docs\/(?:[a-z]+\/)?[A-Z_]*RUNBOOK[A-Z_]*\.md|DEPLOY/);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "a fresh-clone CI job runs the guide's own fenced `selfhost` shell blocks in an empty directory with fakes, builds, serves `out/` and passes the smoke suite; no step needs a card or a secret."
  it("CI has a fresh-clone job that runs the guide's blocks and uses no secrets", () => {
    const ci = read(".github/workflows/ci.yml");
    const job = ci.slice(ci.search(/^\s{2}selfhost[\w-]*:/m));
    expect(ci).toMatch(/^\s{2}selfhost[\w-]*:/m);
    expect(job.split(/\n\s{2}[\w-]+:\n/)[0]).toMatch(/selfhost-guide\.mjs/);
    expect(job.split(/\n\s{2}[\w-]+:\n/)[0]).not.toMatch(/secrets\./);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "guardrails on in the default config and no environment variable or config key can turn one off (a planted `DISABLE_*` flag fails the build)"
  it("every guardrail is on by default; env flags and config keys cannot turn one off; the scanner catches planted flags", () => {
    const keys = Object.keys(GUARDRAIL_DEFAULTS);
    expect(keys).toEqual(expect.arrayContaining(["owner_approval", "suppression", "daily_cap", "opt_out_footer", "reply_stop", "kill_switch"]));
    for (const k of keys) expect(GUARDRAIL_DEFAULTS[k as keyof typeof GUARDRAIL_DEFAULTS], k).toBe(true);
    const env = { DISABLE_SUPPRESSION: "1", DISABLE_OWNER_APPROVAL: "true", GUARDRAILS_OFF: "1" };
    const cfg = readGuardrailConfig({ env, config: { guardrails: { daily_cap: false, suppression: false } } });
    for (const k of keys) expect(cfg[k as keyof typeof cfg], k).toBe(true);
    expect(scanGuardrailFlags({ root: ROOT, paths: [fixture("guardrail-disable-flag.ts")] }).ok).toBe(false);
    expect(scanGuardrailFlags({ root: ROOT, paths: [fixture("guardrail-disable-config.json")] }).ok).toBe(false);
    expect(scanGuardrailFlags({ root: ROOT }).ok).toBe(true);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "README \"Compliance responsibilities\""
  it("README lists the self-hoster's compliance responsibilities", () => {
    const readme = read("README.md");
    const i = readme.search(/^#+ Compliance responsibilities/m);
    expect(i).toBeGreaterThanOrEqual(0);
    const sec = readme.slice(i, i + 3000);
    expect(sec).toMatch(/opt-out/i);
    expect(sec).toMatch(/legal footer|postal address/i);
    expect(sec).toMatch(/100 test users/);
    expect(sec).toMatch(/verif/i);
  });
});
