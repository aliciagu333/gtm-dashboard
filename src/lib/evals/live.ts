/**
 * Hand-run live evals (BP-20, R37, D551, D390). Live runs use the founder's own key inside her
 * included credits, are started by hand (`pnpm evals:live`) and never run in CI. Before any call:
 * without `--yes` or a budget the command prints the estimate and stops; an estimate above the
 * budget is refused.
 */
export interface LivePlan {
  action: "stop" | "refuse" | "run";
  message: string;
}

const usd = (n: number) => `$${n.toFixed(2)}`;

export function planLiveRun({ estimateUsd, budgetUsd, yes }: { estimateUsd: number; budgetUsd: number | null | undefined; yes: boolean }): LivePlan {
  if (!Number.isFinite(estimateUsd) || estimateUsd < 0) return { action: "refuse", message: "The cost estimate is not a number; nothing was run." };
  const est = `Estimated cost: ${usd(estimateUsd)}.`;
  if (budgetUsd === null || budgetUsd === undefined || !Number.isFinite(budgetUsd) || budgetUsd <= 0) {
    return { action: "stop", message: `${est} No budget is set, so nothing was run. Set a budget (--budget <dollars>) and add --yes to run.` };
  }
  if (estimateUsd > budgetUsd) {
    return { action: "refuse", message: `${est} That is above the budget of ${usd(budgetUsd)}, so nothing was run.` };
  }
  if (!yes) return { action: "stop", message: `${est} Budget ${usd(budgetUsd)}. Nothing was run; add --yes to run.` };
  return { action: "run", message: `${est} Within the budget of ${usd(budgetUsd)}. Running.` };
}

export interface LiveReviewerResult {
  e2Kappa: number;
  e3FlawedCaught: number;
  e3GoodPassed: number;
  labelSource: string;
}

/** D390: the reviewer and voice judge stay hold-only until the live E2/E3 bar is met on founder labels. */
export function reviewerMayPass(live: LiveReviewerResult | null): boolean {
  if (!live) return false;
  return live.labelSource === "founder" && live.e2Kappa >= 0.7 && live.e3FlawedCaught >= 1 && live.e3GoodPassed >= 0.9;
}
