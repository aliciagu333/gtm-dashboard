# Design v2 — simple on top, powerful underneath
> Purpose: the redesign that turns ~131 features into 3 screens + settings, built on AG-16/17/18 evidence · Load: warm · Updated: 2026-12-01 · Format: product idea → screens → how the agent behaves → customization → ease targets
> Decisions: D82 (glance first), D83 (LinkedIn paste, founder presses Send), D84 (approve per account; 3 screens). Principles: AG-18 P1–P12. Market: AG-17.

## 1. The product in one sentence
Research agents find the companies most likely to buy and the facts that prove it; the dashboard writes each account's emails and LinkedIn messages the way top sales experts would; you approve each account once; it sends, follows up and stops on its own; you answer replies and walk into meetings knowing what to say.

## 2. What the founder does (the whole job)
1. **Monday, 2 minutes:** accept this week's plan (which customer types, how many accounts, which angles, send pace). (P8)
2. **Daily, ≤10–20 minutes:** clear Today — approve new accounts (whole sequence at once), answer replies, paste-and-send LinkedIn, answer the agent's quick questions. (D84, P4)
3. **Before each meeting, 3 minutes:** read "say this" on the meeting card. (R32)
4. **After each meeting, 30 seconds:** confirm the outcome. (F-S6-06)
5. **Friday, 3 minutes:** read the weekly email — what worked, what changed, Keep or Undo. (F-S7-02, AG-17 copy b)
Everything else runs in the background.

## 3. Three screens, three questions (P10)
### Today — "what needs me now?" (task-based)
Glance row (≤4 cards, one number + one verb each): **Approve 5 accounts · Answer 2 replies · Send 3 on LinkedIn · 1 meeting tomorrow**. Below: one list in this fixed order —
1. Agent asks (one-tap questions, ≤5/day, expire to a safe default) (P4)
2. Replies that need you (every reply needs approval) (D84)
3. Accounts to approve (each opens its full sequence: why this account, the person, the facts with sources, every email + LinkedIn message; Approve all · Edit · Regenerate with a short instruction · Skip with one reason) (AG-17 copy a, c)
4. LinkedIn to send (Paste into LinkedIn / Copy and open; you press Send) (D83)
5. Meetings in the next 24 h (link to the card)
6. Results from your jobs (≤3) (P3)
Top strip: "2 jobs running · sending 6 of 15 today · nothing needs fixing" (P2). Warnings appear here only when action is needed. Empty state: "All done — next: [tomorrow's count]". After ≥4 h away: "Since you left" line (P11).

### Accounts — "what do I know about this company?" (object-based)
Glance row: **42 accounts · 18 in sequence · 6 replied · 3 meetings**. Tabs = customer-type hypotheses (each tab shows contacted / replied / meetings, "too early to tell" under 20). One line per account: company · why now (with age) · status ("waiting for you" / "sending step 2 Thu" / "stopped — replied" / "watching"). Click → account panel: why them (decisions, not steps: "Picked VP Eng over CTO — CTO left in Oct [source]") (P1), people, facts with source + age, the sequence timeline with why nothing has sent yet (AG-17 copy e), Watch / Don't contact / Snooze / Flag wrong fact.

### Meetings — "what's next and what do I say?" (time-based)
Week calendar of company cards: company · time · stage tag · prep status (ready / partial — missing X / not started) (P2). Click → meeting kit: "say this" (≤120 words) first, then 8 short sections, then "evidence chosen / dropped". After the call: one-tap outcome card. Filter by stage replaces the pipeline board; stalled deals show a named reason on the card.

### Settings gear (tiers, P6)
- **Basics (≤7):** pause all · daily cap · digest time · tone · do-not-contact · minutes per day · jobs.
- **Rules:** type plain instructions ("never contact agencies", "lead with hiring news") → shown as editable rules with source and Keep/Undo.
- **Advanced:** thresholds, autonomy per stage, booking/inbox/LinkedIn connections, team & roles, agency clients, cost, data, audit export.
Setup (once, guided): product, stage, sales cycle, voice, inbox, domain check, reply capture, legal identity, booking link.

## 4. How the agent behaves
- **Plan first** (P8): Monday plan card; items reference the plan version.
- **Jobs, not a feed** (P3): every proactive thing comes from a visible job — defaults from onboarding ("find 25 accounts/week in my plan", "watch my accounts for new signals", "prep me 1 day + 2 h before meetings", "re-check stale facts"), plus jobs the founder adds in plain words. Jobs can be paused, edited or deleted. No inferred daily feed (OpenAI Pulse retired, AG-18 C9).
- **Quiet / ask / act** (P4): acts silently on reversible research; asks one-tap questions when unsure; sends only through approval.
- **Earned autonomy, never for approvals of sends** (P7): non-send stages move per item → per batch → automatic + log after 3 clean batches; one click back; a bad batch drops it back.
- **Honest about mistakes** (P9): "What I get wrong" card at setup; a repeated mistake creates a visible fix rule.
- **Checks itself** (AG-17 copy b): the weekly email starts with "did last week's change work?"
- **Approved = queued** (AG-17 copy d): sends go out in the recipient's work hours within caps; cancel anytime.
- **Cost before running** (AG-17 copy f): research batches show an estimate first.
- **Reachable outside the app** (AG-17 exploration): Today summary and weekly email by email (Slack later); links open the review screen — never send from a notification.
- **Words that respect the founder** (P5): "You asked me to find H6 accounts — 6 new", not "your draft is weak".

## 5. Customization without clutter
Defaults come from onboarding answers; Basics covers what most people ever change; Rules turn plain words into visible rules; Advanced holds everything else. Per-account controls (Watch, Don't contact, Snooze) live on the account, not in Settings. Customizable: plan, jobs, tone, voice, rules, caps, digest time, time budget, stages and stall limits, autonomy per non-send stage, notification types, roles, agency clients.

## 6. What changes from the earlier wireframes
- 7 pages → 3 screens + gear. Replies → Today. Pipeline → Meetings filter + stage tag. Lessons → weekly email (+ Lessons view inside Accounts tabs). Segments → Accounts tabs.
- Unit of approval → the account (whole sequence). Every reply still approved.
- New: plan card, jobs, agent-asks cards, rules from plain words, "since you left", "why nothing sent yet", cost preview, "what I get wrong".
- Every feature in FEATURE_MAP.md keeps a home.

## 7. Ease targets (gate before build, P12)
5-second test on Today ≥4/5 correct · first-click ≥80% on 10 core tasks · ≤3 clicks from Today to any decision · UX-Lite ≥80 and SUS ≥74.6 on the prototype · D completes setup without opening Settings · Alicia's own use as archetype C.

## 8. Where we differ from the market (AG-17)
Others automate approval away (11x, Unify, Apollo's stated goal) or approve message by message (Reply.io, Artisan). We approve the real sequence once per account, show cited and dated facts, prepare every meeting by stage, keep LinkedIn Send in the founder's hand, and are open source.
