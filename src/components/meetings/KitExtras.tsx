"use client";

/**
 * BP-27 kit extras, under a meeting's prep kit (lazy-loaded): the next meeting's kit stage, the
 * enterprise pack, the stage artifacts (editable drafts, never sent), lookalikes fed back to
 * research after an estimate the founder confirms, and Ask the kit (answers with source links,
 * or "I can't answer that from your sources"). Every change goes through src/lib/kits/* and the
 * action wrapper. Model-written text is shown only as plain text.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { CallModelDeps } from "@/lib/ai/client";
import type { Kit } from "@/lib/meetings/kit";
import type { Artifact, ArtifactKind } from "@/lib/kits/artifacts";
import type { AskAnswer } from "@/lib/kits/ask";
import type { LookalikeEstimate } from "@/lib/kits/lookalikes";
import { KIT_STAGES, KIT_STAGE_LABELS, type KitStage } from "@/lib/meetings/kit-stages";
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";

type Clock = () => number;
const idem = (label: string) => `${label}:${crypto.randomUUID()}`;

export function KitExtras({
  db, ctx, kit, meetingId, ai, nowMs, zone, onStatus,
}: { db: Db; ctx: ActionContext; kit: Kit; meetingId: string; ai: CallModelDeps | null; nowMs: Clock; zone: string; onStatus: (m: string) => void }) {
  return (
    <>
      <StagePicker db={db} ctx={ctx} meetingId={meetingId} current={kit.kind as KitStage} onStatus={onStatus} />
      {kit.enterprisePack ? (
        <section aria-label="Enterprise pack" className="card">
          <h2>Enterprise pack</h2>
          {kit.enterprisePack.sections.map((s) => (
            <div key={s.key}>
              <h3>{s.title}</h3>
              {s.items.length === 0 ? (
                <p className="wrap muted">{s.emptyText}</p>
              ) : (
                <ul>
                  {s.items.map((it, i) => (
                    <li key={i} className="wrap">
                      <PlainText>{it.text}</PlainText>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      ) : null}
      <Artifacts db={db} ctx={ctx} kitId={kit.id} nowMs={nowMs} zone={zone} onStatus={onStatus} />
      <AskKit db={db} ctx={ctx} kitId={kit.id} ai={ai} nowMs={nowMs} zone={zone} />
    </>
  );
}

function StagePicker({ db, ctx, meetingId, current, onStatus }: { db: Db; ctx: ActionContext; meetingId: string; current: KitStage; onStatus: (m: string) => void }) {
  const [value, setValue] = useState<KitStage>(current);
  const save = async () => {
    const r = await (await import("@/lib/meetings/kit-stages")).pickKitStage(db, ctx, { meetingId, kitStage: value, idempotencyId: idem("kit-stage") });
    onStatus(r.ok ? `Meeting stage set to ${KIT_STAGE_LABELS[value]}. The next kit is built for it.` : r.message);
  };
  return (
    <div className="field">
      <label htmlFor={`kit-stage-${meetingId}`}>Meeting stage</label>
      <select id={`kit-stage-${meetingId}`} value={value} onChange={(e) => setValue(e.target.value as KitStage)}>
        {KIT_STAGES.map((k) => (
          <option key={k} value={k}>
            {KIT_STAGE_LABELS[k]}
          </option>
        ))}
      </select>
      <Button contract="KIT.stage" onClick={() => void save()}>
        Use this stage
      </Button>
    </div>
  );
}

const REFERENCE_SPLIT = "\n\nReference as of ";

function Artifacts({ db, ctx, kitId, nowMs, zone, onStatus }: { db: Db; ctx: ActionContext; kitId: string; nowMs: Clock; zone: string; onStatus: (m: string) => void }) {
  const [links, setLinks] = useState<Array<{ kind: ArtifactKind; title: string }>>([]);
  const [open, setOpen] = useState<Artifact | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    void (async () => setLinks(await (await import("@/lib/kits/artifacts")).artifactLinks(db, ctx.ws, kitId)))();
  }, [db, ctx.ws, kitId]);

  const onOpen = async (kind: ArtifactKind) => {
    if (open?.kind === kind) return setOpen(null);
    const a = await (await import("@/lib/kits/artifacts")).openArtifact(db, ctx.ws, { kitId, kind });
    setOpen(a);
    // The consent script's dated reference line is shown under the editor, not inside it.
    setText(a.kind === "consent_script" ? a.body.split(REFERENCE_SPLIT)[0] : a.body);
  };
  const onSave = async () => {
    if (!open) return;
    const body = open.kind === "consent_script" && open.body.includes(REFERENCE_SPLIT) ? text + REFERENCE_SPLIT + open.body.split(REFERENCE_SPLIT)[1] : text;
    const r = await (await import("@/lib/kits/artifacts")).saveArtifact(db, ctx, { artifactId: open.id, body, idempotencyId: idem("artifact") });
    onStatus(r.ok ? "Saved. It stays a draft for you; nothing is sent." : r.message);
    if (r.ok) setOpen({ ...open, body });
  };

  if (links.length === 0) return null;
  return (
    <section aria-label="Stage artifacts" className="card">
      <h2>For this stage</h2>
      <div className="stack">
        {links.map((l) => (
          <Button key={l.kind} contract="ART.open" ariaExpanded={open?.kind === l.kind} onClick={() => void onOpen(l.kind)}>
            {l.title}
          </Button>
        ))}
      </div>
      {open ? (
        <div>
          <h3>{open.title}</h3>
          <p className="wrap muted">A draft for you to edit and use. Nothing is sent from here.</p>
          <div className="field">
            <textarea id={`artifact-${open.kind}`} aria-label={open.title} rows={10} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {open.kind === "consent_script" && open.source ? (
            <>
              <p className="wrap muted">Reference as of {open.source.asOf}. This is a dated reference list, not legal advice. Laws change: check current law before you record.</p>
              <p className="wrap">
                <a href={open.source.url} target="_blank" rel="noreferrer noopener" data-contract="ART.source">
                  Source: {open.source.name}
                </a>
              </p>
            </>
          ) : null}
          <div className="stack">
            <Button contract="ART.save" primary onClick={() => void onSave()}>
              Save draft
            </Button>
            {open.kind === "lookalikes" ? <Lookalikes db={db} ctx={ctx} kitId={kitId} body={text} nowMs={nowMs} zone={zone} onStatus={onStatus} /> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Lookalikes({ db, ctx, kitId, body, nowMs, zone, onStatus }: { db: Db; ctx: ActionContext; kitId: string; body: string; nowMs: Clock; zone: string; onStatus: (m: string) => void }) {
  const [est, setEst] = useState<LookalikeEstimate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onEstimate = async () => {
    const m = await import("@/lib/kits/lookalikes");
    const r = await m.estimateLookalikes(db, ctx, { kitId, candidates: m.parseCandidates(body), nowMs: nowMs() });
    if (!r.ok) return setError(r.message);
    setError(null);
    setEst(r.data);
  };
  const onConfirm = async () => {
    if (!est) return;
    const m = await import("@/lib/kits/lookalikes");
    const r = await m.confirmLookalikes(db, ctx, { estimateId: est.estimateId, idempotencyId: idem("lookalike"), nowMs: nowMs(), zone });
    setEst(null);
    if (!r.ok) return setError(r.message);
    setError(null);
    onStatus(m.LOOKALIKE_MESSAGES.queued(r.data?.queued ?? 0));
  };
  return (
    <>
      <Button contract="LOOKALIKE.send" onClick={() => void onEstimate()}>
        Add lookalikes to research
      </Button>
      {est ? (
        <div role="dialog" aria-label="Research estimate" className="card">
          <p className="wrap">
            Research {est.accounts} {est.accounts === 1 ? "company" : "companies"} for about ${est.usd.toFixed(2)} of your AI credit.
            {est.skipped.length ? ` Skipped ${est.skipped.length}: ${est.skipped.map((s) => `${s.domain} (${s.reason === "suppressed" ? "do not contact" : s.reason.replace("_", " ")})`).join(", ")}.` : ""}
          </p>
          <div className="stack">
            <Button contract="LOOKALIKE.send" primary onClick={() => void onConfirm()}>
              Confirm and start research
            </Button>
            <Button contract="ART.cancel" onClick={() => setEst(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

function AskKit({ db, ctx, kitId, ai, nowMs, zone }: { db: Db; ctx: ActionContext; kitId: string; ai: CallModelDeps | null; nowMs: Clock; zone: string }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onAsk = useCallback(async () => {
    if (!ai) return setError("Add your Claude key in Settings to ask the kit.");
    setBusy(true);
    try {
      const r = await (await import("@/lib/kits/ask")).askKit(db, ctx, { kitId, question: q, ai, nowMs: nowMs(), zone, idempotencyId: idem("ask") });
      if (!r.ok) {
        setAnswer(null);
        return setError(r.message);
      }
      setError(null);
      setAnswer(r.data);
    } finally {
      setBusy(false);
    }
  }, [ai, db, ctx, kitId, q, nowMs, zone]);
  return (
    <section aria-label="Ask the kit" className="card">
      <h2>Ask the kit</h2>
      <div className="field">
        <label htmlFor={`ask-${kitId}`}>Ask the kit a question</label>
        <input id={`ask-${kitId}`} value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Button contract="KIT.ask" primary disabled={busy} onClick={() => void onAsk()}>
        Ask
      </Button>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {answer ? (
        <section aria-label="Answer">
          <p className="wrap">
            <PlainText>{answer.answer}</PlainText>
          </p>
          {answer.sources.length ? (
            <ul>
              {answer.sources.map((s) => (
                <li key={s.claimId} className="wrap">
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noreferrer noopener" data-contract="KIT.source">
                      <PlainText>{s.label}</PlainText>
                    </a>
                  ) : (
                    <PlainText>{s.label}</PlainText>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
