"use client";

/**
 * First value (BP-10, F-S1-06): right after setup step 2, up to 3 ranked accounts arrive one by
 * one, with progress in words. Each card (FV.open) opens to its sourced reasons (FV.source links
 * open the page in a new tab) and a preview draft whose footer reads "added at setup". Nothing
 * here can send, queue or approve: the drafts are previews (F-S3-02). "Continue setup"
 * (FV.continue) goes to the next setup step.
 */
import { useEffect, useRef, useState } from "react";
import type { FirstValueAccount, FirstValueApi, FirstValueView } from "@/lib/app/first-value-view";
import { Button } from "../ds/Button";
import { StatusLine } from "../ds/StatusLine";

interface Card {
  key: string;
  rank: number;
  name: string;
  domain: string;
  reasons: Array<{ text: string; sourceUrl: string; quote: string }>;
  draft: { subject: string; body: string } | null;
}

const fromView = (v: FirstValueView): Card[] =>
  v.accounts.map((a) => ({ key: a.accountId, rank: a.rank, name: a.name, domain: a.domain, reasons: a.reasons, draft: a.draft }));

const fromAccount = (a: FirstValueAccount): Card => ({
  key: a.accountId,
  rank: a.rank,
  name: a.name,
  domain: a.domain,
  reasons: a.reasons,
  draft: { subject: a.draft.subject, body: `${a.draft.body}\n\n${a.draft.footer}` },
});

function progressWords(n: number, done: boolean): string {
  if (done) return n === 1 ? "Found 1 account." : `Found ${n} accounts.`;
  if (n === 0) return "Reading your website and looking for accounts that fit…";
  return `Found ${n} of 3 accounts. Still looking…`;
}

export function FirstValue({ api, onContinue }: { api: FirstValueApi; onContinue: () => void }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [view, setView] = useState<FirstValueView | null>(null);
  const [running, setRunning] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let live = true;
    void (async () => {
      try {
        const r = await api.start((a) => {
          if (live) setCards((cs) => (cs.some((c) => c.key === a.accountId) ? cs : [...cs, fromAccount(a)]));
        });
        if (!live) return;
        if (r.ok) {
          setView(r.view);
          setCards(fromView(r.view));
        } else setProblem(r.message);
      } catch {
        if (live) setProblem("First value stopped before it finished. Continue setup: research picks up from there.");
      } finally {
        if (live) setRunning(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [api]);

  const run = view?.run ?? null;
  const couldNotRead = run?.couldNotRead ?? [];
  return (
    <section className="setup-step" aria-labelledby="fv-h">
      <h2 id="fv-h" tabIndex={-1}>
        Your first accounts
      </h2>
      <p className="wrap">Accounts that fit your stage, each with the facts behind it and a draft to look at. Nothing is sent from here.</p>
      <StatusLine message={problem ? "" : progressWords(cards.length, !running)} />
      {cards.length ? (
        <ol className="fv-list">
          {cards.map((c) => {
            const isOpen = open === c.key;
            const panel = `fv-card-${c.rank}`;
            return (
              <li key={c.key} className="card fv-card">
                <button
                  type="button"
                  className="btn fv-open"
                  data-contract="FV.open"
                  aria-expanded={isOpen}
                  aria-controls={panel}
                  onClick={() => setOpen(isOpen ? null : c.key)}
                >
                  <span>#{c.rank}</span> <span className="wrap">{c.name}</span> <span className="muted">{c.domain}</span>
                </button>
                <div id={panel} hidden={!isOpen}>
                  {isOpen ? (
                    <>
                      <h3>Why them</h3>
                      <ul>
                        {c.reasons.map((r, i) => (
                          <li key={i} className="wrap">
                            {r.text}{" "}
                            <a data-contract="FV.source" href={r.sourceUrl} target="_blank" rel="noopener noreferrer">
                              Source<span className="sr-only"> for reason {i + 1} (opens in a new tab)</span>
                            </a>
                            <blockquote className="muted wrap">&ldquo;{r.quote}&rdquo;</blockquote>
                          </li>
                        ))}
                      </ul>
                      {c.draft ? (
                        <>
                          <h3>Preview draft</h3>
                          <p className="wrap">
                            <strong>{c.draft.subject}</strong>
                          </p>
                          <p className="wrap fv-body">{c.draft.body}</p>
                          <p className="muted wrap">This is a preview. It can&rsquo;t be sent until your footer is added at setup.</p>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {problem ? <p className="notice wrap">{problem}</p> : null}
      {run?.message ? <p className="notice wrap">{run.message}</p> : null}
      {couldNotRead.length ? (
        <>
          <h3>What we couldn&rsquo;t read</h3>
          <ul>
            {couldNotRead.map((x) => (
              <li key={x.url} className="wrap">
                {x.url}: {x.reason}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="action-row">
        <Button contract="FV.continue" primary onClick={onContinue}>
          Continue setup
        </Button>
      </div>
    </section>
  );
}
