# UX principles — review-first outbound dashboard (AG-7)
> Serves: R9, R10, R23, R24 · Claim IDs from AG-7 FINDINGS · L = judgment
North star: qualified meetings booked + held, deals closed.

## A. Review UI
1 Every send needs approval at launch; LinkedIn copied and sent by hand (C17, C19, C20, C31).
2 Autonomy later, per segment, opt-in, only once drafts are rarely edited; high-value accounts gated permanently (C20; threshold L).
3 Editing cheaper than approve-as-is: editor open with cursor placed, one-key sentence regenerate, no correction form (C23).
4 Each factual claim beside its source (link, date, ≤14-word snippet); unsourced claims red and blocked until edited/confirmed (C17, C19).
5 Forced check only on factual lines; none on tone/CTA — forcing functions work but cost users effort (C24).
6 Standing "AI can be wrong on facts" note; no single aggregate confidence score (C24).
7 Queue starts with "why this account, why now" evidence, then the draft (C19; order L).
8 Keyboard queue clearing: approve, edit, skip with reason, snooze; reasons feed learning (C27; L).
9 First emails <80 words by default; highest quality bar on email 1; 4–7 touches (C22).
10 One-click outcomes: reply type, booked, held, stage moved, loss reason; report held meetings + opportunities, not "pipeline" (C17, C21).

## B. Daily review flow
11 One daily queue capped at safe volume: first touches (warm-up-capped), due follow-ups, replies, next-24h briefs (C19, C20, C28).
12 Design for ~20 minutes/day and show time taken (C20; target L).
13 Meeting prep in the same queue (differentiator = founder-specific talk tracks + objections through close, L; HubSpot already does basic pre-call briefs) the day before (brief, talk track, questions, objections, proof, next step) (C21).

## C. Onboarding / time to first value
14 First value <5 minutes, no integrations: paste URL + one-line ICP → 3 researched accounts with sourced drafts (C25).
15 Connect tools progressively, only when the next action needs them (C26).
16 First bulk run capped at 10 accounts with cost estimate shown first (C26).

## D. Cost visibility + BYOK
17 Live cost meter per account/day/month by LLM, search, enrichment; monthly cap stops runs (C3, C26).
18 Estimated cost before every bulk action (C10–C13).
19 BYOK: default env key, optional per-user keys, model per task, fallbacks, AI-call audit log (C3, C9).
20 Visible data policy: label providers/tiers that train on inputs; redact/block modes for private notes (C9, C11).

## E. GTM setup tracker
21 Tasks with lead time, owner, due date, status, "blocks sending/meetings" flag (L).
22 Sending-setup track blocks sending until: SPF/DKIM/DMARC + TLS; one-click + opt-out within 48h (Google) / 10 business days (CAN-SPAM); postal address; suppression list; 2–3 weeks warm-up (C20, C28–C30).
23 Dinner/event track: ≤10–12 guests; briefing + sync ≥48h before; reminder 1–2 days before; debrief ≤24h; follow-ups 24–48h (C32); events = high-yield channel (C33 Low; L).
24 Demo slots, group chat/community, proof assets: templates without evidence-backed lead times (L).
25 Each task shows which meetings/accounts it unblocks; setup ranked by meeting impact (L).

## F. Guardrails
26 Never automate LinkedIn sends (C31). 27 Every email: sender identity, physical address, opt-out (C29, C30). 28 Warn on named EU/UK individuals (lawful basis, right to object) (C30). 29 No AI-performance marketing claims without evidence (C34).
