import type { Metadata } from "next";
import { Brand } from "@/components/ds/Brand";
import { PRIVACY_TEXT } from "@/lib/legal/privacy-text";

// BP-09b (HELP.privacy): the plain-language privacy page, matching "Where your data lives" on /data.
// Static: no client code, no network calls. BP-11 extends this same page for SEC-49: the
// "Who processes your data" words come from the one shared copy in src/lib/legal/privacy-text.
export const metadata: Metadata = { title: "Privacy · GTM dashboard" };

export default function PrivacyPage() {
  return (
    <main className="legal-page">
      <p className="legal-brand">
        <a href="/" aria-label="Outbound, back to the app">
          <Brand />
        </a>
      </p>
      <h1>Privacy</h1>
      <p className="wrap">
        This dashboard runs in your browser. There is no server of ours, no account with us and no tracking. We never
        receive your data.
      </p>

      <section aria-labelledby="privacy-where-h">
        <h2 id="privacy-where-h">Where your data lives</h2>
        <p className="wrap">
          Your data is in this browser and your Google Drive. AI requests go to Anthropic with your key. Email goes
          through your Gmail. We never receive any of it.
        </p>
        <ul>
          <li className="wrap">
            <strong>This browser</strong> keeps your workspace in a real database on this device.
          </li>
          <li className="wrap">
            <strong>Your Google Drive</strong> keeps your backups, in a private app folder only this app can open.
          </li>
        </ul>
      </section>

      <section aria-labelledby="privacy-processors-h">
        <h2 id="privacy-processors-h">Who processes your data</h2>
        {PRIVACY_TEXT.split("\n\n").map((p) => (
          <p className="wrap" key={p}>
            {p}
          </p>
        ))}
      </section>

      <section aria-labelledby="privacy-anthropic-h">
        <h2 id="privacy-anthropic-h">Anthropic (AI, with your own key)</h2>
        <p className="wrap">
          Research, drafts and suggestions are written by Anthropic&rsquo;s AI. Your browser sends each request
          straight to Anthropic with the API key you added. Anthropic processes the text in that request, such as
          public facts about an account and your draft, under its own terms for API customers. Your key stays in this
          browser and is never written to your database or a backup.
        </p>
      </section>

      <section aria-labelledby="privacy-google-h">
        <h2 id="privacy-google-h">Google (sign-in, Gmail, Drive)</h2>
        <ul>
          <li className="wrap">
            <strong>Sign-in:</strong> Google confirms who you are. We get your name and email address in this browser
            only.
          </li>
          <li className="wrap">
            <strong>Gmail:</strong> emails you approve are sent from your own Gmail, and replies are read from it so
            they show up here. Nothing is sent without your approval.
          </li>
          <li className="wrap">
            <strong>Drive:</strong> backups of your workspace are saved to your own Drive app folder.
          </li>
        </ul>
        <p className="wrap">You can remove this app&rsquo;s access at any time in your Google account settings.</p>
      </section>

      <section aria-labelledby="privacy-limited-h">
        <h2 id="privacy-limited-h">Google user data</h2>
        <p className="wrap">
          Our use of information received from Google APIs will adhere to the Google API Services User Data Policy,
          including the Limited Use requirements. Gmail and Drive data is used only to show you your own replies and
          keep your backups. Reply text goes to Anthropic only from your own browser with your own key, so the AI can
          sort and draft answers; it never passes through a server of ours, because there is none. Google data is
          never used for advertising, never sold and never read by people.
        </p>
      </section>

      <section aria-labelledby="privacy-never-h">
        <h2 id="privacy-never-h">What we never do</h2>
        <ul>
          <li className="wrap">Collect analytics, run tracking scripts or sell data.</li>
          <li className="wrap">Use data taken from LinkedIn.</li>
          <li className="wrap">Send anything in your name that you did not approve.</li>
        </ul>
      </section>

      <section aria-labelledby="privacy-report-h">
        <h2 id="privacy-report-h">Problem reports</h2>
        <p className="wrap">
          &ldquo;Report a problem&rdquo; shows you the whole report first. Keys, tokens, email addresses and names are
          removed. It leaves only if you email it from your own email app, open the GitHub issue or copy it yourself.
          Email goes only to the person running this beta; GitHub issues are public.
        </p>
      </section>

      <section aria-labelledby="privacy-delete-h">
        <h2 id="privacy-delete-h">Deleting your data</h2>
        <p className="wrap">
          On <a href="/data/">Where your data lives</a> you can download a backup or delete everything on this device.
          Backups in your Drive are yours to delete there.
        </p>
      </section>

      <p>
        <a href="/terms/">Terms of use</a>
      </p>
    </main>
  );
}
