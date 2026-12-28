"use client";

/**
 * The setup wizard host (SCREENS_SPEC §2; contract row SETUP.back). It shows one registered
 * step at a time, in registry order (CT-1/setup-steps), starting at the first unfinished step
 * worked out from saved data, so a founder who leaves comes back where they stopped and never
 * needs Settings to finish. The address carries the step (?step=id), so the browser Back button
 * and our Back button both show the previous step with its saved answers; neither writes
 * (UI-28, UI-91). A step past the first unfinished one can't be opened. After Back/forward cache
 * restores the page, the state is read again from the database (UI-07).
 *
 * Later prompts add their steps to the registry and their views to STEP_VIEWS below.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { SetupApi, SetupView } from "@/lib/app/setup-types";
import { Button } from "../ds/Button";
import { StatusLine } from "../ds/StatusLine";
import { NoticeStep } from "./NoticeStep";
import { ClaudeStep } from "./ClaudeStep";
import { CompanyStep } from "./CompanyStep";
import { CycleStep, PaceStep, StageStep } from "./SetupSteps";
import { HealthStep, InboxStep, LegalStep, SetupTracker } from "./SendingSteps";
import { BookingStep } from "./BookingStep";

// BP-05a step 0 (with its CSV import) loads on demand, so the other steps never carry it (UI-92).
// BP-10 first value loads on demand too.
const FirstValue = dynamic(() => import("./FirstValue").then((m) => m.FirstValue), { ssr: false });
const Step0Step = dynamic(() => import("./Step0Step").then((m) => m.Step0Step), { ssr: false });

export interface StepViewProps {
  api: SetupApi;
  view: SetupView;
  /** The step's answers are saved: go to the next step. */
  onDone: () => void;
  announce: (m: string) => void;
  /** Saved data changed (the setup tracker reads it again). */
  changed: () => void;
  /** Open an earlier step (false when it can't be opened now). */
  goTo: (id: string) => boolean;
}

function NoticeView({ api, view, onDone, announce }: StepViewProps) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const onAck = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const r = await api.ack();
      if (r.ok) onDone();
      else announce(r.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return <NoticeStep acknowledged={view.state.noticeAckAt !== null} busy={busy} onAck={onAck} />;
}

/** D264: connect Claude before the website is read, the first thing that needs it. */
function ClaudeView({ api, view, onDone, announce }: StepViewProps) {
  return (
    <ClaudeStep
      masked={view.claude?.masked ?? null}
      onConnect={api.connectClaude}
      onSkip={() => {
        api.skipClaude();
        onDone();
      }}
      onDone={onDone}
      announce={announce}
    />
  );
}

function CompanyView({ api, view, onDone, announce, goTo }: StepViewProps) {
  const onConnectClaude = view.claude && !view.claude.masked ? () => void goTo("claude") : undefined;
  return <CompanyStep api={api} state={view.state} onDone={onDone} announce={announce} onConnectClaude={onConnectClaude} />;
}

// BP-04b's steps. Each goes on to the next step, through to the booking link (D269).
/** Moves on when the save worked; otherwise returns the field message. */
async function thenNext(save: Promise<string | null>, onDone: () => void): Promise<string | null> {
  const msg = await save;
  if (msg === null) onDone();
  return msg;
}

function FirstValueView({ api, onDone }: StepViewProps) {
  return <FirstValue api={api.firstValue} onContinue={onDone} />;
}

function StageView({ api, view, onDone }: StepViewProps) {
  return <StageStep saved={view.answers.traction} onPick={(t) => thenNext(api.pickStage(t), onDone)} />;
}

function CycleView({ api, view, onDone }: StepViewProps) {
  return <CycleStep saved={view.answers.cycle} onPick={(c) => thenNext(api.pickCycle(c), onDone)} />;
}

/** BP-05a step 0 (step 4): saving the hypothesis, or confirming the shared facts, finishes it. */
function Step0View({ api, view, onDone }: StepViewProps) {
  if (!view.step0) return null;
  const h = api.step0;
  const handlers = {
    ...h,
    saveHypothesis: async (fields: Parameters<typeof h.saveHypothesis>[0]) => {
      const r = await h.saveHypothesis(fields);
      if (r.ok) onDone();
      return r;
    },
    confirmFacts: async (facts: Parameters<typeof h.confirmFacts>[0]) => {
      const r = await h.confirmFacts(facts);
      if (r.ok) onDone();
      return r;
    },
  };
  const done = view.step0.done;
  const skip = () => {
    if (!done) api.skipStep0();
    onDone();
  };
  return (
    <>
      <Step0Step view={view.step0} handlers={handlers} />
      <div className="action-row">
        <Button contract="SETUP.step0.skip" onClick={skip}>
          {!done ? "Skip for now" : view.stage === "pre_seed" ? "Keep as is" : "Continue"}
        </Button>
      </div>
    </>
  );
}

function PaceView({ api, view, onDone }: StepViewProps) {
  return (
    <PaceStep
      stage={view.stage}
      saved={view.answers}
      onSave={(minutes, goal) => thenNext(api.savePace(minutes, goal), onDone)}
    />
  );
}

/** BP-16 step 9: the booking link. Saving it (or skipping for now) finishes setup. */
function BookingView({ api, view }: StepViewProps) {
  return <BookingStep current={view.answers.bookingUrl} onSave={api.saveBookingLink} onSkip={() => window.location.assign("/")} onDone={() => window.location.assign("/")} />;
}

/** The test-registered step 3 (D167): e2e only, until BP-04b registers the real one. */
function TestStep3View() {
  return (
    <section className="setup-step" aria-labelledby="step-test3-h">
      <h2 id="step-test3-h" tabIndex={-1}>
        Next step
      </h2>
      <p className="wrap">This step is a stand-in used by automated tests.</p>
    </section>
  );
}

// BP-11's steps 6, 8 and 9: Continue moves on; the tracker below them reads saved data again.
function InboxView({ api, onDone, changed }: StepViewProps) {
  return <InboxStep api={api.sending} onNext={onDone} onChanged={changed} />;
}

function HealthView({ api, onDone, changed }: StepViewProps) {
  return <HealthStep api={api.sending} onNext={onDone} onChanged={changed} />;
}

function LegalView({ api, onDone, changed }: StepViewProps) {
  return <LegalStep api={api.sending} onNext={onDone} onChanged={changed} />;
}

/** Steps that show the setup tracker (what still stops sending) under them. */
const TRACKER_STEPS = new Set(["inbox", "health", "legal"]);

const STEP_VIEWS: Record<string, (p: StepViewProps) => ReactNode> = {
  notice: NoticeView,
  claude: ClaudeView,
  company: CompanyView,
  first_value: FirstValueView,
  stage: StageView,
  cycle: CycleView,
  step0: Step0View,
  booking: BookingView,
  pace: PaceView,
  test_step3: TestStep3View,
  inbox: InboxView,
  health: HealthView,
  legal: LegalView,
};

function stepFromAddress(): string | null {
  return new URLSearchParams(window.location.search).get("step");
}

/** The step to show: the one the address asks for, if it is not past the first unfinished step. */
function pick(view: SetupView, asked: string | null): string | null {
  const resume = view.steps.find((s) => s.id === view.resumeId) ?? null;
  const wanted = view.steps.find((s) => s.id === asked) ?? null;
  if (wanted && (!resume || wanted.order <= resume.order)) return wanted.id;
  return resume?.id ?? null;
}

/**
 * `extras` renders the optional channels where SCREENS_SPEC §2 and BP-26 place them (D247):
 * Outlook beside the inbox choice (inbox step, and the done screen), the other channels with
 * the setup tracker (inbox, health, legal and done). Never on the earlier steps.
 */
export function SetupWizard({
  api,
  initial,
  extras,
}: {
  api: SetupApi;
  initial: SetupView;
  extras?: (outlook: boolean) => ReactNode;
}) {
  const [view, setView] = useState<SetupView>(initial);
  const [stepId, setStepId] = useState<string | null>(() => pick(initial, stepFromAddress()));
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [trackerVersion, setTrackerVersion] = useState(0);
  const headingFocus = useRef(false);

  const go = useCallback((id: string | null, how: "push" | "replace") => {
    const url = id ? `/setup?step=${encodeURIComponent(id)}` : "/setup?step=done";
    if (how === "push") window.history.pushState({ step: id }, "", url);
    else window.history.replaceState({ step: id }, "", url);
    headingFocus.current = true;
    setStepId(id);
  }, []);

  // Keep the address in step with what is shown, without adding a history entry.
  useEffect(() => {
    const id = pick(initial, stepFromAddress());
    window.history.replaceState({ step: id }, "", id ? `/setup?step=${encodeURIComponent(id)}` : "/setup?step=done");
  }, [initial]);

  // Browser Back/forward, and a page restored from the back-forward cache: read the database again.
  useEffect(() => {
    const reread = async () => {
      const v = await api.load();
      setView(v);
      headingFocus.current = true;
      setStepId(pick(v, stepFromAddress()));
    };
    const onPop = () => void reread();
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) void reread();
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("pageshow", onShow);
    };
  }, [api]);

  // Move focus to the new step's heading so keyboard and screen-reader users start there.
  useEffect(() => {
    if (!headingFocus.current) return;
    headingFocus.current = false;
    document.querySelector<HTMLElement>("main h2")?.focus();
  }, [stepId, view]);

  const index = stepId ? view.steps.findIndex((s) => s.id === stepId) : -1;

  const onDone = async () => {
    const v = await api.load();
    setView(v);
    // Connecting Claude can happen at any time (Today and the tracker link here): go back to
    // where setup stopped, not through every step again.
    if (stepId === "claude") return go(v.resumeId, "push");
    const current = v.steps.findIndex((s) => s.id === stepId);
    const next = v.steps[current + 1] ?? null;
    go(next ? pick(v, next.id) : null, "push");
  };

  const changed = useCallback(() => setTrackerVersion((n) => n + 1), []);

  /** A tracker item's fix opens its step in place, if that step can be opened now. */
  const goTo = (id: string): boolean => {
    const target = pick(view, id);
    if (target !== id) return false;
    go(id, "push");
    return true;
  };

  const onBack = async () => {
    if (busy || index <= 0) return;
    setBusy(true);
    try {
      const v = await api.load();
      setView(v);
      go(v.steps[index - 1].id, "push");
    } finally {
      setBusy(false);
    }
  };

  if (!stepId) {
    return (
      <>
        <section className="setup-step" aria-labelledby="setup-done-h">
          <h2 id="setup-done-h" tabIndex={-1}>
            Setup is done
          </h2>
          <p className="wrap">
            <a href="/">Go to Today</a>
          </p>
        </section>
        <SetupTracker api={api.sending} version={trackerVersion} onGo={goTo} />
        {extras ? extras(true) : null}
        <StatusLine message={status} />
      </>
    );
  }

  const View = STEP_VIEWS[stepId];
  return (
    <>
      <div className="setup-progress-row">
        <p className="setup-eyebrow">{`Step ${index + 1} of ${view.steps.length}`}</p>
        <span className="meter setup-meter" aria-hidden="true">
          {view.steps.map((st, i) => (
            <b key={st.id} className={i <= index ? "on" : undefined} />
          ))}
        </span>
      </div>
      {View ? (
        <View key={stepId} api={api} view={view} onDone={() => void onDone()} announce={setStatus} changed={changed} goTo={goTo} />
      ) : (
        <section className="setup-step" aria-labelledby="step-missing-h">
          <h2 id="step-missing-h" tabIndex={-1}>
            This step isn&rsquo;t ready yet
          </h2>
        </section>
      )}
      {index > 0 ? (
        <div className="setup-nav">
          <Button contract="SETUP.back" onClick={() => void onBack()}>
            Back
          </Button>
        </div>
      ) : null}
      {TRACKER_STEPS.has(stepId) ? <SetupTracker api={api.sending} version={trackerVersion} onGo={goTo} /> : null}
      {extras && TRACKER_STEPS.has(stepId) ? extras(stepId === "inbox") : null}
      <StatusLine message={status} />
    </>
  );
}
