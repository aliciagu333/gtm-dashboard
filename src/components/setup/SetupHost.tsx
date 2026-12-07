"use client";

/**
 * Minimal /setup host for BP-04b's steps (step 3, the sales-cycle question, step 5) and BP-05a's
 * step 0 (step 4, between the sales cycle and step 5). It shows
 * the first unfinished step, worked out from saved answers (CT-1/setup-steps), so a founder
 * who leaves at step 5 comes back to step 5. BP-04a's setup wizard replaces this host and
 * registers these same steps through registerStageSteps().
 */
import dynamic from "next/dynamic";
import type { SetupView } from "@/lib/app/stage-view";
import type { SalesCycle, Traction } from "@/lib/stage/seed";
import { CycleStep, PaceStep, StageStep } from "./SetupSteps";
import type { Step0Handlers } from "./Step0Step";

// BP-05a step 0 (with its CSV import) loads on demand, so the other steps never carry it (UI-92).
const Step0Step = dynamic(() => import("./Step0Step").then((m) => m.Step0Step), { ssr: false });

export function SetupHost({
  view,
  onStage,
  onCycle,
  onPace,
  step0,
}: {
  view: SetupView;
  onStage: (t: Traction) => Promise<string | null>;
  onCycle: (c: SalesCycle) => Promise<string | null>;
  onPace: (minutes: 10 | 20 | 30, goal: number) => Promise<string | null>;
  step0: Step0Handlers;
}) {
  if (view.step === "stage") return <StageStep key="stage" onPick={onStage} />;
  if (view.step === "cycle") return <CycleStep key="cycle" onPick={onCycle} />;
  if (view.step === "step0" && view.step0) return <Step0Step key="step0" view={view.step0} handlers={step0} />;
  if (view.step === "pace") return <PaceStep key="pace" stage={view.stage} onSave={onPace} />;
  return (
    <section aria-label="Setup is done">
      <h2 id="setup-done-h">Setup is done</h2>
      <p className="wrap">
        <a href="/">Go to Today</a>
      </p>
    </section>
  );
}
