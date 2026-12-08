// `pnpm evals:live` (BP-20, R37, D551): the hand-run live eval on the founder's own key. It is
// never run in CI and no workflow holds a key. Before any call it prints the estimated cost;
// without --yes or a budget it stops, and an estimate above the budget is refused.
//
//   pnpm evals:live --set E1 [--set E3] [--budget 5] [--yes]
//
// Live recording needs each agent's prompt and caller; a set whose agent is not built on this
// branch is listed and skipped (nothing is called for it).
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { planLiveRun } from "../../src/lib/evals/live";
import { loadRegistry, loadSet } from "../../src/lib/evals/sets";
import { specForId } from "../../src/lib/ai/registry";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const config = JSON.parse(readFileSync(path.join(ROOT, "docs", "evals", "live-config.json"), "utf8")) as {
  budget_usd: number | null;
  k: number;
  tokens_per_call: { input: number; output: number };
};

const args = process.argv.slice(2);
const yes = args.includes("--yes");
const flag = (name: string) => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]] : []));
const budgetArg = flag("--budget")[0];
const budgetUsd = budgetArg !== undefined ? Number(budgetArg) : config.budget_usd;
const wanted = flag("--set");
const sets = loadRegistry().filter((s) => wanted.length === 0 || wanted.includes(s.set));

/** Sets whose live caller exists on this branch (filled in as each agent's prompt lands). */
const LIVE_RUNNERS: Record<string, (set: string) => Promise<void>> = {};

async function main(): Promise<number> {
  let estimate = 0;
  for (const s of sets) {
    const set = loadSet(s.set);
    const spec = specForId(set.manifest.model_id ?? "");
    if (!spec) throw new Error(`${s.set}: unknown model ${set.manifest.model_id}`);
    const calls = set.cases.length * config.k;
    const usd = calls * ((config.tokens_per_call.input / 1e6) * spec.inPerMTok + (config.tokens_per_call.output / 1e6) * spec.outPerMTok);
    estimate += usd;
    console.log(`${s.set}: ${set.cases.length} cases x ${config.k} runs on ${spec.id}, about $${usd.toFixed(2)}`);
  }
  const plan = planLiveRun({ estimateUsd: estimate, budgetUsd, yes });
  console.log(plan.message);
  if (plan.action !== "run") return plan.action === "refuse" ? 1 : 0;
  for (const s of sets) {
    const run = LIVE_RUNNERS[s.set];
    if (!run) {
      console.log(`${s.set}: its agent is not built on this branch yet; skipped, nothing was called.`);
      continue;
    }
    await run(s.set);
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
