# AG-15 Flow patterns (our own words; no designs copied)
> Serves: R29, R30, R33 · Builds on AG-13 PATTERN_LIBRARY · Claims: AG-15 FINDINGS C1–C30. All picks are (L). Fixed rules: Owner approves every send (agency: client founder as Guest, D80); LinkedIn by hand; ≤30/day ramp from 10; opt-out ≤48h; gmail.send only in hosted beta; no numeric AI confidence; WCAG 2.2 AA.

## F1. Onboarding → first value
- P1 Setup-first (Clay CRM first; Instantly sending + DNS + warmup; C9–C10). Pros: ready to send. Cons: no value until plumbing is done; 24–72h DNS waits.
- P2 Widget home with personalized checklist (Apollo, C11). Pros: progress shown. Cons: still setup steps.
- P3 Value-first: ICP sentence → 3 evidenced accounts → first draft → connect gmail.send only to send it (L). Pros: value before any credential. Cons: research must be fast; untested.
- **Pick (hypothesis; metric: time to first approved send):** P3, then a short checklist on Today (connect sending, add booking link, set cycle length). Ask "typical sales cycle" during onboarding (sets risk defaults, F6).
- Personas: D needs P3 + plain labels; A may connect first; E needs the data-use/sharing screen at connect time; F creates the client workspace first; G/H join by invite.

## F2. Account / signal view → action
- P1 Signal table with letter grades (UserGems, C13). Cons: opaque grades, no dates; conflicts with no-numeric rule.
- P2 Profile with tabs + primary action + AI snippet (Common Room C15, Apollo C16). Cons: freshness hidden.
- P3 "Why now" header: each reason with source + age; actions Draft / Snooze until new signal / Follow / Flag wrong (L).
- P1 pro: scannable. P2 pro: depth in one place.
- **Pick:** P3 on the account page; list view = table of plain-language reasons, no grades; stale reasons greyed out and not used in drafts (default staleness: 90 days for news/funding/launches, 30 days for hiring; L; F-S2-04).
- Personas: C table + filters; D sentences; E source visible; H reasons only.

## F3. Pre-meeting brief
- P1 Pushed prep before the meeting (Gong 15/30 min; C4–C5). Cons: notification noise.
- P2 On-demand brief: summary + timeline + Ask with sources (Momentum, C7). Cons: must remember to open.
- P3 Rehearsal (Gong dry run, C5). Optional, later.
- Pros: P1 timely; P2 always current; P3 builds confidence. Personas: A/B/D one screen; G assigned meetings; E sources + packs; H agenda only.
- **Pick:** P1 delivery (digest link + reminder before the meeting) opening a P2-style kit; first-call kit from public evidence, labelled; Ask cites sources; P3 later.

## F4. Post-meeting capture → learning
- P1 Auto-sync to records (Fathom, C6). Cons: no review, overwrites edits, matching misses.
- P2 Manual edits + history (Attio, C8). Cons: effort → skipped.
- Data sources in hosted beta (gmail.send only, AG-12 TECH §2): meetings from the founder's booking-link webhook or a "Booked" button; replies from a Gmail forwarding filter to the app's inbound address, a "Replied" button, or paste; opt-outs from a hosted one-click unsubscribe link in every email plus reply triage — suppressed at once, confirmed ≤48h.
- **Pick:** AI-prefilled outcome card → founder confirms in one step → only confirmed data trains learning; never overwrite human edits; keep history; "unmatched meeting" item in the queue; follow-ups still need approval.

## F5. Navigation / home (1–10 users)
- P1 Collapsible sidebar + bookmarks + top-bar settings (HubSpot, C17). Heavy for solo.
- P2 Lean sidebar + Cmd+K, no home (Twenty, C18). No "what now".
- P3 Widget home with dismissible recommendations (Apollo, C11). Risk of a dashboard nobody uses (C24).
- Pros: P1 scales; P2 fast and lean; P3 gives a start point.
- **Pick:** sidebar with Today first + Cmd+K + Settings at the bottom; Today is a fixed list (approvals, replies, meetings, risks), not widgets; recommendations have done/snooze/dismiss.

## F6. Pipeline risk settings
- P1 One global idle limit. Wrong for long cycles.
- P2 Per-reason thresholds, per-stage "stalled", defaults by cycle length (Gong, C1–C3).
- **Pick:** P2 with our own reason list, prefilled from the cycle-length answer using Gong's typical values (No Activity 7/14/7, Ghosted 4/7/4 days; C3) as a starting point; Owner/Admin edits; applies immediately (build choice, L). P2 pro: fits each cycle. Personas: D never opens it; C/E tune; H sees reasons.

## F7. Approval queue under fatigue
- P1 Approve each item, no help. Risk: 93%-style acceptance (C22).
- P2 Classifier auto-approval (C22). Not allowed for sends; OK for research/drafting steps.
- P3 Lightened review: evidence-gated drafts, diff from similar approved drafts, forced pause on unusual items, fatigue metrics (L).
- **Pick:** P3 for sends; P2-style automation only for non-send steps. The queue shows LinkedIn items as hand-send tasks (copy → send by hand → Mark sent) and the send meter with the 10→30 ramp. Fatigue metrics are internal, per user, never a per-item AI score. Hypothesis to test: approve-without-edit rate stays below the nudge line. Personas: A/B/D solo approvers most at risk; E needs the approval log.

## F8. Agency client sign-off
- P1 Loom + written OK outside the tool (C25). Pros: familiar to clients. Cons: no audit trail; approval assumed after a written deadline.
- P2 Client login with section access (Instantly C26, Smartlead C27). No approval step.
- P3 Guest sign-off link: password, expiry, revoke; approve/reject with notes; bulk (C28).
- **Pick:** P3 for ICP, account sample and message angles only (logged, expiring), plus read-only client reporting. Guest links never approve sends; bulk approve never applies to sends. No approval on silence or deadline. Per-send approval: client founder as Guest in-app, item by item (D80). Personas: F primary; E may reuse for legal review; H ≈ client viewer.

## F9. Roles & settings (small teams)
- P1 Owner/Admin/Member + per-group share levels (folk, C20). Standard plan everyone-Admin is too loose.
- P2 Fine-grained scopes (HubSpot, AG-13 C30). Overkill for 1–10.
- **Pick:** Owner · Admin · Member · Viewer · Guest (PERMISSIONS.md); send approval: Owner, and in agency workspaces the client founder as Guest (D80); per-person email sharing level (Private / Subject only / Shared). Personas: A/B/D zero setup; E/F roles day 1; G Member proposing; H Viewer.
