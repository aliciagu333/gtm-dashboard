"use client";

/**
 * How to get a Claude key (D264), shown in setup's "Connect Claude" step and in Settings. Facts
 * from platform.claude.com/docs/en/about-claude/api-credits-for-subscribers, checked 2026-12-23:
 * Max, Ultra and Team include monthly API credits, claimed once by linking a Console
 * organization, with no card; Free and Pro don't. A plan's normal chat allowance can't be used by
 * other apps, so the credits are the only way to run on a subscription.
 */
import { useId, useState } from "react";

const BILLING = "https://claude.ai/settings/billing";
const CONSOLE = "https://platform.claude.com/";
const CREDITS_DOC = "https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers";

function Out({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function ClaudeGuide() {
  const name = useId();
  const [included, setIncluded] = useState(true);
  return (
    <div className="setup-step">
      <fieldset className="setup-choices">
        <legend>Which Claude plan do you have?</legend>
        {(
          [
            [true, "Max, Ultra or Team"],
            [false, "Pro or Free"],
          ] as const
        ).map(([v, label]) => (
          <div key={label} className="setup-choice">
            <input type="radio" id={`${name}-${v}`} name={name} checked={included === v} onChange={() => setIncluded(v)} />
            <label htmlFor={`${name}-${v}`}>{label}</label>
          </div>
        ))}
      </fieldset>
      <p className="wrap">
        {included
          ? "Your plan includes free monthly API credits: $100 on Max, $200 on Ultra, and $20 to $100 per seat on Team. You claim them once, with no card."
          : "Pro and Free plans don’t include API credits. You would pay Anthropic for what you use, or you can skip this for now."}
      </p>
      <ol className="guide-steps">
        {included ? (
          <li>
            <strong>Claim your credits.</strong> Open <Out href={BILLING}>Claude billing settings</Out>. Under API credits, link
            your Console organization. On Team, an owner does this in Organization settings, then Billing. Choose carefully: only
            Anthropic support can change the link later.
          </li>
        ) : (
          <li>
            <strong>Add a little credit.</strong> Open the <Out href={CONSOLE}>Claude Console</Out> and press Add funds. Leave
            auto-reload off, so it can never charge you again on its own.
          </li>
        )}
        <li>
          <strong>Create a key.</strong> In the <Out href={CONSOLE}>Claude Console</Out>, press Get API key. If it asks where your
          code runs, choose “Somewhere else”. Copy the key: it is shown only once.
        </li>
        <li>
          <strong>Paste it below</strong> and press Save and test.
        </li>
      </ol>
      {included ? (
        <p className="setup-hint">
          No API credits section? Your plan must be at least 7 days old. When a month&rsquo;s credits run out, the agent stops until
          the next month unless you choose to add funds. <Out href={CREDITS_DOC}>How the credits work</Out>
        </p>
      ) : null}
    </div>
  );
}
