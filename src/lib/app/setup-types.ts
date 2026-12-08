/**
 * The setup wizard's client-side API (BP-04a): what the wizard and its step views call. Types
 * only, so the setup components never pull the storage stack into the first-load bundle
 * (UI-92); src/lib/app/setup-view.ts builds the real API once the database is open.
 */
import type { ProfileFields } from "../setup/profile";
import type { SetupResult, SetupState } from "../setup/actions";
import type { CompanyStage } from "../contracts/stage-config";
import type { SalesCycle, Traction } from "../stage/seed";
import type { Step0View } from "./step0-view";
import type { Step0Handlers } from "@/components/setup/Step0Step";
import type { FirstValueApi } from "./first-value-view";

export type { SetupResult, SetupState };

export interface SetupStepInfo {
  id: string;
  order: number;
}

export interface SetupView {
  /** Every registered step, in order. */
  steps: SetupStepInfo[];
  /** The first unfinished step, or null when setup is complete. */
  resumeId: string | null;
  state: SetupState;
  /** The workspace's current stage (BP-04b), which names step 5's goal; null before step 3. */
  stage: CompanyStage | null;
  /** BP-05a step 0 (step 4): the saved list for the current stage; null before step 3. */
  step0: Step0View | null;
}

/** A BP-04b step's save: null when saved, else the message to show by the field. */
export type StepSave = Promise<string | null>;

export interface SetupApi {
  load(): Promise<SetupView>;
  ack(): Promise<SetupResult>;
  readSite(url: string, base: string): Promise<SetupResult>;
  saveText(text: string, base: string): Promise<SetupResult>;
  confirm(fields: ProfileFields, base: string): Promise<SetupResult>;
  /** BP-04b: step 3 "Where you are", the sales-cycle question and step 5 "Time and pace". */
  pickStage(traction: Traction): StepSave;
  pickCycle(cycle: SalesCycle): StepSave;
  savePace(minutes: 10 | 20 | 30, weeklyGoal: number): StepSave;
  /** BP-05a: step 0's saves (hypothesis, customer lists, CSV import, shared facts). */
  step0: Step0Handlers;
  /** BP-10: first value right after step 2 (previews only; it never blocks setup). */
  firstValue: FirstValueApi;
}
