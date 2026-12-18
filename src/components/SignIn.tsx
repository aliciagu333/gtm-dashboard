"use client";

/**
 * Sign-in screen (F-S1-01). "Continue with Google" opens the token pop-up from the click;
 * "Try with sample data" needs no sign-in. Failures (blocked pop-up, missing scope, Workspace
 * admin block) show a specific, actionable message and the button stays usable (UI-96, SEC-53).
 * Styled to the approved design in the design pass (D242).
 */
import { Brand } from "./ds/Brand";

export function SignIn({
  onGoogle,
  onSample,
  error,
  adminGuide,
  clientId = "",
}: {
  onGoogle: () => void;
  onSample: () => void;
  error: string | null;
  adminGuide: boolean;
  /** BP-31: shown to Workspace admins so they can trust the app by its client ID. */
  clientId?: string;
}) {
  return (
    <div className="signin-page">
      <section aria-labelledby="signin-heading" className="signin">
        <Brand />
        <h2 id="signin-heading">Sign in</h2>
        <p className="wrap signin-value">Find the companies that fit, and get outreach drafts you approve before anything sends.</p>
        <p>Sign in with Google to keep your work saved and backed up to your own Google Drive.</p>
        <div className="signin-actions">
          <button type="button" className="btn btn-primary" data-contract="AUTH.google" onClick={onGoogle}>
            Continue with Google
          </button>
          <button type="button" className="btn" data-contract="AUTH.sample" onClick={onSample}>
            Try with sample data
          </button>
        </div>
        <p className="note wrap">
          Your mail stays in your Gmail and Drive, and AI text goes only to Anthropic with your own key. Read the{" "}
          <a href="/privacy">privacy policy</a> and <a href="/terms">terms</a>.
        </p>
        {error && !adminGuide ? (
          <p role="alert" className="notice">
            {error}
          </p>
        ) : null}
        {adminGuide ? (
          <section aria-labelledby="trust-guide-heading" className="guide" role="alert">
            <h3 id="trust-guide-heading">Trust this app (2 minutes)</h3>
            <p>
              Your Google Workspace admin hasn&rsquo;t approved this app yet. Open your Google Workspace security controls,
              find this app, and choose Trust &mdash; then come back and continue. No access? Use &ldquo;Try with sample
              data&rdquo; or copy-and-send for now.
            </p>
            <p className="wrap">
              For your IT team: in Google&rsquo;s console, open Security, API controls, App access control, add this app
              by its client ID and set it to Trusted.{clientId ? <> Client ID: <code className="wrap">{clientId}</code></> : null}
            </p>
          </section>
        ) : null}
      </section>
    </div>
  );
}
