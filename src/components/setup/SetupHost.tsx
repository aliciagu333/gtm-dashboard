"use client";

/**
 * Minimal /setup host for BP-04b's steps (step 3, the sales-cycle question, step 5). It shows
 * the first unfinished step, worked out from saved answers (CT-1/setup-steps), so a founder
 * who leaves at step 5 comes back to step 5. BP-04a's setup wizard replaces this host and
 * registers these same steps through registerStageSteps().
 */
import type { SetupView } from "@/lib/app/stage-view";
import type { SalesCycle, Traction } from "@/lib/stage/seed";
import { CycleStep, PaceStep, StageStep } from "./SetupSteps";

export function SetupHost({
  view,
  onStage,
  onCycle,
  onPace,
}: {
  view: SetupView;
  onStage: (t: Traction) => Promise<string | null>;
  onCycle: (c: SalesCycle) => Promise<string | null>;
  onPace: (minutes: 10 | 20 | 30, goal: number) => Promise<string | null>;
}) {
  if (view.step === "stage") return <StageStep key="stage" onPick={onStage} />;
  if (view.step === "cycle") return <CycleStep key="cycle" onPick={onCycle} />;
  if (view.step === "pace") return <PaceStep key="pace" stage={view.stage} onSave={onPace} />;
  return (
    <section aria-labelledby="setup-done-h">
      <h2 id="setup-done-h">Setup is done</h2>
      <p className="wrap">
        <a href="/">Go to Today</a>
      </p>
    </section>
  );
}
