/**
 * The setup wizard's client-side API (BP-04a): what the wizard and its step views call. Types
 * only, so the setup components never pull the storage stack into the first-load bundle
 * (UI-92); src/lib/app/setup-view.ts builds the real API once the database is open.
 */
import type { ProfileFields } from "../setup/profile";
import type { SetupResult, SetupState } from "../setup/actions";
import type { ResearchProgress } from "../setup/company-research";
import type { CompanyStage } from "../contracts/stage-config";
import type { SalesCycle, Traction } from "../stage/seed";
import type { Step0View } from "./step0-view";
import type { Step0Handlers } from "@/components/setup/Step0Step";
import type { FirstValueApi } from "./first-value-view";
import type { DomainVerdict } from "../health/domain";
import type { TrackerItem } from "../setup/tracker";
import type { ConnectKeyResult } from "../ai/connect-key";

/** BP-11: the legal identity form's values (GC-F2). */
export interface LegalValues {
  legalEntity: string;
  postalAddress: string;
  privacyUrl: string;
  retentionMonths: number;
}

export type LegalField = "legal_entity" | "postal_address" | "privacy_url" | "retention_months";

/** A save outcome: ok, or the message to show (tied to its field when one is named). */
export interface LegalSaveOutcome {
  ok: boolean;
  field?: LegalField;
  message?: string;
}

/** BP-11 step 8: what the sending-health step shows before any button is pressed. */
export interface HealthView {
  /** The founder's sending address, and its domain (null when it isn't a valid address). */
  fromAddress: string | null;
  domain: string | null;
  sendMode: "gmail" | "manual" | null;
  /** The last stored or computed verdict; null until the domain is checked. */
  verdict: DomainVerdict | null;
  /** A free Gmail address: Google signs it; no records of the founder's to check (N/A). */
  freeGmail: boolean;
}

export type HealthOutcome = { ok: true; verdict: DomainVerdict } | { ok: false; message: string };

/** BP-11: setup steps 6 (Inbox), 8 (Sending health), 9 (Legal) and the setup tracker. */
export interface SendingSetupApi {
  sendMode(): Promise<"gmail" | "manual" | null>;
  chooseMode(mode: "gmail" | "manual"): StepSave;
  health(): Promise<HealthView>;
  recheck(): Promise<HealthOutcome>;
  /** False where Gmail can't be connected from setup (the sample company). */
  canConnectGmail: boolean;
  /** The address Gmail is connected as in this tab (D269), or null. */
  gmailAddress(): string | null;
  /** True while this page holds Google's Gmail access (a page load drops it). */
  gmailReady(): boolean;
  /** Asks Google for Gmail from the founder's click and connects the mailbox (GMAIL.connect). */
  connectGmail(): Promise<{ ok: true; address: string } | { ok: false; message: string }>;
  /** "Send a test to myself": null when sent, else the message. */
  sendTest(): StepSave;
  shareSteps(verdict: DomainVerdict): Promise<string>;
  legal(): Promise<LegalValues | null>;
  saveLegal(v: LegalValues): Promise<LegalSaveOutcome>;
  tracker(): Promise<TrackerItem[]>;
}

export type { SetupResult, SetupState };

export interface SetupStepInfo {
  id: string;
  order: number;
}

/** What the founder already answered, so a step they come back to shows it (D272). */
export interface SetupAnswers {
  traction: Traction | null;
  cycle: SalesCycle | null;
  minutes: 10 | 20 | 30 | null;
  weeklyGoal: number | null;
  bookingUrl: string | null;
}

export interface SetupView {
  /** The saved answers for the steps that are one question each. */
  answers: SetupAnswers;
  /** Every registered step, in order. */
  steps: SetupStepInfo[];
  /** The first unfinished step, or null when setup is complete. */
  resumeId: string | null;
  state: SetupState;
  /** The workspace's current stage (BP-04b), which names step 5's goal; null before step 3. */
  stage: CompanyStage | null;
  /** Setup's "Connect Claude" step (D264): the saved key, masked; null when the step isn't offered. */
  claude: { masked: string | null } | null;
  /** BP-05a step 0 (step 4): the saved list for the current stage; null before step 3. */
  step0: Step0View | null;
}

/** A BP-04b step's save: null when saved, else the message to show by the field. */
export type StepSave = Promise<string | null>;

export interface SetupApi {
  load(): Promise<SetupView>;
  ack(): Promise<SetupResult>;
  /** D264: check the pasted Claude key and keep it if Anthropic accepts it. */
  connectClaude(raw: string): Promise<ConnectKeyResult>;
  /** Go on without Claude for this visit. */
  skipClaude(): void;
  /** D269: move past Step 0 for this visit; research still waits for it. */
  skipStep0(): void;
  readSite(url: string, base: string, onProgress?: (p: ResearchProgress) => void): Promise<SetupResult>;
  saveText(text: string, base: string): Promise<SetupResult>;
  confirm(fields: ProfileFields, base: string, removedFounders?: readonly string[]): Promise<SetupResult>;
  /** BP-04b: step 3 "Where you are", the sales-cycle question and step 5 "Time and pace". */
  pickStage(traction: Traction): StepSave;
  pickCycle(cycle: SalesCycle): StepSave;
  savePace(minutes: 10 | 20 | 30, weeklyGoal: number): StepSave;
  /** BP-05a: step 0's saves (hypothesis, customer lists, CSV import, shared facts). */
  step0: Step0Handlers;
  /** BP-10: first value right after step 2 (previews only; it never blocks setup). */
  firstValue: FirstValueApi;
  /** BP-11: inbox, sending health, legal and the tracker. */
  sending: SendingSetupApi;
  /** BP-16: the booking link (step 9). */
  saveBookingLink(url: string): StepSave;
}
