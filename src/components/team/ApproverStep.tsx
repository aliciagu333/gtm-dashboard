"use client";

/**
 * "Who approves sends?" (BP-32 step 2, F-S1-02, contract SETUP.approver). Me: you are the Owner and
 * approve every send. Someone else: their Owner seat waits for them, and nothing can send until they
 * sign in on their own device with that Google account. The invite goes through Google Drive's own
 * share notification, never Gmail (D116).
 */
import { useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { chooseApprover } from "@/lib/shared/setup";
import { Button } from "../ds/Button";

export function ApproverStep({ db, ctx, nowMs, onDone }: { db: Db; ctx: ActionContext; nowMs: () => number; onDone: () => void }) {
  const [choice, setChoice] = useState<"me" | "someone_else">("me");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [invited, setInvited] = useState<string | null>(null);

  const onContinue = async () => {
    if (invited) {
      onDone();
      return;
    }
    setError(null);
    const r = await chooseApprover(db, ctx, choice === "me" ? { choice: "me" } : { choice: "someone_else", email, nowMs: nowMs() });
    if (!r.ok) {
      setError(r.message);
      return;
    }
    if (choice === "me") onDone();
    else {
      setInvited(email.trim().toLowerCase());
      // A history entry, so Back stays on this page and a reload shows the saved seat (UI-91).
      window.history.pushState(null, "", "/setup?step=approver");
    }
  };

  return (
    <section className="setup-step" aria-labelledby="step-approver-h">
      <h2 id="step-approver-h" tabIndex={-1}>
        Who approves sends?
      </h2>
      {invited ? (
        <>
          <p className="wrap">
            Invite the person who approves sends: we&rsquo;ve saved an Owner seat for {invited}. Nothing can send until they
            sign in on their own device with that Google account. You&rsquo;ll set things up as an Admin.
          </p>
        </>
      ) : (
        <fieldset data-contract="SETUP.approver">
          <legend className="wrap">Only this person can approve emails and replies before they go out.</legend>
          <label className="field-inline">
            <input type="radio" name="approver" value="me" checked={choice === "me"} onChange={() => setChoice("me")} />
            Me
          </label>
          <label className="field-inline">
            <input type="radio" name="approver" value="someone_else" checked={choice === "someone_else"} onChange={() => setChoice("someone_else")} />
            Someone else
          </label>
          {choice === "someone_else" ? (
            <div className="field">
              <label htmlFor="approver-email">Their Google email</label>
              <input
                id="approver-email"
                type="email"
                value={email}
                autoComplete="off"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "approver-email-error" : undefined}
                onChange={(e) => setEmail(e.target.value)}
              />
              {error ? (
                <p id="approver-email-error" className="field-error wrap">
                  {error}
                </p>
              ) : null}
            </div>
          ) : null}
        </fieldset>
      )}
      <div className="action-row">
        <Button contract="CMP.approver.continue" primary onClick={() => void onContinue()}>
          Continue
        </Button>
      </div>
    </section>
  );
}
