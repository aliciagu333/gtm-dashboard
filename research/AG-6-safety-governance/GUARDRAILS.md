# GUARDRAILS — non-negotiable rules for the build (AG-6)
> Serves: R2, R23 · Run: 2026-11-30 · Rules cite FINDINGS claim IDs; (L) = judgment
> **Build spec (D100, D102):** the buildable version of this research is docs/spec/GUARDRAILS_CODE.md. Where they differ, the spec wins.


## A. Human control
G1 No email or LinkedIn message leaves without explicit founder approval (C1, C2, C6, C7).
G2 Approval = risk-tiered batch; each draft shows source URLs and lists its factual claims; one-at-a-time for new segment/domain, claims about prospect's company, price/money claims, EU/UK/CA recipients, drafts influenced by inbound content (C8, C9; tiers L).
G3 Log edit/override rate per batch; 100% approvals with zero edits over a long run → prompt a spot-check (C8, C9; L).
G4 Global kill switch checked at send time, plus per-mailbox pause (C2; L).
G5 Daily caps per mailbox; ramp from 10/day, cap 30/day (D66 default, reconciled with AG-12); new separate domains warm up 4–6 weeks (C13, C14; L).

## B. Prompt-injection containment
G6 All scraped pages, profiles, search results and inbound emails are untrusted (C1, C6).
G7 Untrusted content read only by a quarantined, tool-less model returning schema-checked fields (company, signal, short quote, URL, date); free text never enters planner/sender prompts as instructions (C4, C6).
G8 Plan then execute: actions per prospect fixed before untrusted content is read (C4).
G9 No single agent context combines private data, untrusted content and outbound communication / arbitrary fetch (C5, C7).
G10 Reply triage only classifies; replies never trigger tool calls; booking/follow-ups go back through G1 (C5, C7; L).
G11 Least privilege: scoped OAuth, separate credentials per function, authorization enforced in code (C2).
G12 Red-team before launch and on each model change, incl. planted injection strings (C1, C3).

## C. Audit log
G13 Append-only log: source URL + date per fact, model/prompt version, original draft, edits, approver, timestamps, send result, bounces, opt-outs, complaints (C2, C21).
G14 For any person, the log shows where their data came from and every message sent (C17, C20, C21).

## D. Deliverability and reputation
G15 Block sending unless SPF + DKIM pass and DMARC (p=none or stricter) aligns with From — bulk-sender rule applied to all as a stricter default (C10–C12; L).
G16 Hackathon: founder's real Workspace domain at low volume (a new domain can't warm up in time); launch: separate sending domain/mailbox (D66; C14; L).
G17 Verify addresses before sending; auto-pause a mailbox at ≥2% bounces (C13).
G18 Track complaints; auto-pause at 0.1%, hard stop well before 0.3% (C10, C11).
G19 Near 5,000/day → one-click List-Unsubscribe is mandatory (bulk rule) (C10–C12); offer a plain opt-out to all (G23).

## E. Opt-out and do-not-contact
G20 One global suppression list (person, email, domain) checked before research, before drafting and at send (C15, C16).
G21 Honor opt-outs within 48h (product default; legal limit 10 business days), target immediately; "remove me / stop / not interested / wrong person" auto-suppressed (C11, C14b, C18). *(Wrong person: per D80/D81, steps pause at once; suppressed when the ask-for-owner reply is sent or after 48h.)*
G22 Suppressed records never deleted; keep minimum data (C15).
G23 Every email has a working plain-language opt-out live ≥30 days (C14b).

## F. Message content (legal floor)
G24 Accurate From/Reply-To, non-deceptive subject, real identity, valid postal address (C14b, C15, C18).
G25 EU/UK first message: who is sending, data source, why, right to object, link to privacy notice (C16, C20).
G26 Message relates to the recipient's professional role (C16, C18).
G27 Factual claims about the prospect only from logged sources; no invented personalization (C13; L).

## G. Data handling and privacy
G28 Founder = data controller; onboarding requires legal entity, postal address, privacy-notice URL, retention period (C20, C22; L).
G29 Fixed max retention (default 12 months without engagement, then purge except suppression data); updates never restart the clock (C17; L).
G30 Never collect restricted data (non-public profiles, connection-only fields); never scrape LinkedIn (C17, C27).
G31 Access/deletion requests handled within 30 days (C20, C22; L).
G32 Geography gates: Canada needs CASL conspicuous-publication proof else block; UK flags sole traders/partnerships, block unless consented; other EU states (beyond France/UK) consent-required until researched (C15, C18, C19; L).
G33 No tracking pixels for EU/UK recipients by default (C15; L).

## H. AI transparency and platforms
G34 Any agent conversing with prospects without a human sending each message must identify as AI (C24, C26).
G35 AI-drafted, human-approved email: no mandatory label; configurable footer; revisit if guidance changes (C25, C26; L).
G36 LinkedIn draft-only: tool opens profile, human copies and sends; no automation or contact import (C27).
G37 Never strip provider AI-content marking (C24; L).

## I. Open-source hygiene
G38 README "Compliance responsibilities"; all guardrails on by default; no shared hosted prospect database across users (C17, C22; L).
G39 API keys and OAuth tokens encrypted, never logged; no data sharing between tenants (C2, C11; L).
