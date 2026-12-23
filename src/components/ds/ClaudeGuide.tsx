/**
 * How to get a Claude key (D264, D267), shown in setup's "Connect Claude" step and in Settings:
 * two links with one or two word steps, and the rest under "Need help?". Facts from
 * platform.claude.com/docs/en/about-claude/api-credits-for-subscribers and /get-api-key, checked
 * 2026-12-23: Max, Ultra and Team include monthly API credits, claimed once by linking a Console
 * organization, with no card; Free and Pro don't. A plan's normal chat allowance can't be used by
 * other apps, so the credits are the only way to run on a subscription.
 */
import type { ReactNode } from "react";

const BILLING = "https://claude.ai/settings/billing";
const KEYS = "https://platform.claude.com/keys/api-keys";
const FUNDS = "https://platform.claude.com/spending/billing";
const CREDITS_DOC = "https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers";

function Out({ href, button, children }: { href: string; button?: boolean; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={button ? "btn" : undefined}>
      {children}
    </a>
  );
}

/** The presses to make on the page the link opens, in order. */
function Presses({ steps }: { steps: string[] }) {
  return (
    <ol className="guide-presses">
      {steps.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}

/** `paste` is the last step: setup puts its "Paste key" button there. */
export function ClaudeGuide({ paste }: { paste: ReactNode }) {
  return (
    <div className="guide">
      <p className="wrap">Free with the monthly API credits in Max, Ultra and Team plans. No card needed.</p>
      <ol className="guide-steps">
        <li>
          <Out href={BILLING} button>
            Claim credits
          </Out>
          <Presses steps={["API credits", "Pick organization", "Link"]} />
        </li>
        <li>
          <Out href={KEYS} button>
            Get a key
          </Out>
          <Presses steps={["Same organization", "Create key", "Somewhere else", "Copy"]} />
        </li>
        <li>{paste}</li>
      </ol>
      <details className="wrap">
        <summary>Need help?</summary>
        <ul className="guide-help">
          <li>
            <strong>Pick the organization carefully.</strong> Only Anthropic support can change the link later. You need the Admin
            or Billing role in it.
          </li>
          <li>
            <strong>On Team,</strong> an owner claims the credits in Organization settings, then Billing.
          </li>
          <li>
            <strong>No API credits section?</strong> Your plan must be at least 7 days old.
          </li>
          <li>
            <strong>On Pro or Free?</strong> These plans don&rsquo;t include API credits. You can <Out href={FUNDS}>add funds</Out>{" "}
            and leave auto-reload off, or skip this for now.
          </li>
          <li>
            <strong>Asked for a scope?</strong> Choose one workspace, such as Default.
          </li>
          <li>
            <strong>How much is it?</strong> $100 a month on Max, $200 on Ultra, and $20 to $100 per seat on Team, up to $500. When it
            runs out, the agent stops until the next month unless you add funds. <Out href={CREDITS_DOC}>How the credits work</Out>
          </li>
        </ul>
      </details>
    </div>
  );
}
