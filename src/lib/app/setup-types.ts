/**
 * The setup wizard's client-side API (BP-04a): what the wizard and its step views call. Types
 * only, so the setup components never pull the storage stack into the first-load bundle
 * (UI-92); src/lib/app/setup-view.ts builds the real API once the database is open.
 */
import type { ProfileFields } from "../setup/profile";
import type { SetupResult, SetupState } from "../setup/actions";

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
}

export interface SetupApi {
  load(): Promise<SetupView>;
  ack(): Promise<SetupResult>;
  readSite(url: string, base: string): Promise<SetupResult>;
  saveText(text: string, base: string): Promise<SetupResult>;
  confirm(fields: ProfileFields, base: string): Promise<SetupResult>;
}
