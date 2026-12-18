import type { Metadata } from "next";
import { Brand } from "@/components/ds/Brand";

// BP-09b: Terms of use in plain words. Static page, readable without signing in.
export const metadata: Metadata = { title: "Terms of use · GTM dashboard" };

export default function TermsPage() {
  return (
    <main className="legal-page">
      <p className="legal-brand">
        <a href="/" aria-label="Outbound, back to the app">
          <Brand />
        </a>
      </p>
      <h1>Terms of use</h1>
      <p className="wrap">
        This dashboard is free, open-source software. It runs in your browser, and you use it with your own Google
        account and your own Anthropic key.
      </p>

      <section aria-labelledby="terms-yours-h">
        <h2 id="terms-yours-h">You stay in charge</h2>
        <ul>
          <li className="wrap">You approve every email and reply before it is sent. You press Send on LinkedIn yourself.</li>
          <li className="wrap">You are responsible for what you send and for following the email and privacy laws that apply to you.</li>
          <li className="wrap">Anyone who asks not to be contacted is stopped everywhere, at once.</li>
        </ul>
      </section>

      <section aria-labelledby="terms-costs-h">
        <h2 id="terms-costs-h">Costs</h2>
        <p className="wrap">
          The dashboard costs nothing. AI requests are billed to your own Anthropic account, within the daily limit you
          set in Settings.
        </p>
      </section>

      <section aria-labelledby="terms-services-h">
        <h2 id="terms-services-h">Other services</h2>
        <p className="wrap">
          Your use of Google (sign-in, Gmail, Drive) and Anthropic follows their own terms. See{" "}
          <a href="/privacy/">Privacy</a> for what each one processes.
        </p>
      </section>

      <section aria-labelledby="terms-warranty-h">
        <h2 id="terms-warranty-h">No warranty</h2>
        <p className="wrap">
          The software is provided as it is, without any warranty, under its open-source license. Keep backups on: they
          are how you recover your workspace.
        </p>
      </section>

      <p>
        <a href="/">Back to the app</a>
      </p>
    </main>
  );
}
