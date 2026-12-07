"use client";

/**
 * The data-use notice (F-S1-08, contract rows SETUP.notice.ack and SETUP.notice.yourdata). Shown
 * before the founder's website is read: what is searched, what is kept and where, for how long,
 * how to delete it, and who handles it (Anthropic with the founder's own key, Google for Gmail
 * and the Drive backup, the makers receive nothing). "Your data" opens Settings -> Your data;
 * "I understand" is a button, so a link prefetch can never acknowledge it (UI-28).
 */
import { Button } from "../ds/Button";

export function NoticeStep({ acknowledged, busy, onAck }: { acknowledged: boolean; busy: boolean; onAck: () => void }) {
  return (
    <section className="setup-step" aria-labelledby="step-notice-h" aria-busy={busy || undefined}>
      <h2 id="step-notice-h" tabIndex={-1}>
        How we use your data
      </h2>
      <p className="wrap">Before we read your website, here is what happens with your data.</p>
      <dl className="setup-facts">
        <dt>What we search</dt>
        <dd>
          Your website, and public pages about the companies we research: news, job posts, company registries, filings and
          code pages. Never LinkedIn.
        </dd>
        <dt>What we keep</dt>
        <dd>What you tell us, the pages we read, the facts we take from them and your drafts. They stay in this browser and in your Google Drive.</dd>
        <dt>How long</dt>
        <dd>Until you delete it. If someone asks not to be emailed, we keep a scrambled note of that so they are never emailed again.</dd>
        <dt>How to delete</dt>
        <dd>
          Export or delete it any time in Settings, under{" "}
          <a href="/data?from=setup#your-data" data-contract="SETUP.notice.yourdata">
            Your data
          </a>
          .
        </dd>
        <dt>Who handles it</dt>
        <dd>
          Anthropic processes AI requests made with your own key. Google holds your Gmail and your Drive backup. We, the makers
          of this app, receive nothing.
        </dd>
      </dl>
      {acknowledged ? <p className="setup-hint">You&rsquo;ve already read this.</p> : null}
      <div className="action-row">
        <Button contract="SETUP.notice.ack" primary onClick={onAck}>
          I understand
        </Button>
      </div>
    </section>
  );
}
