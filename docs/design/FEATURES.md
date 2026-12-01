# Feature list (P4b step 2)
> Purpose: every feature the dashboard needs, by build slice, with priority, archetypes and a pass/fail test · Load: warm · Updated: 2026-12-01 (v3.0: round 0 fixes, D99) · Format: D78 step 2; IDs F-S#-nn

## How to read this
- **Priority.** Must = needed before the private beta (P7). Should = during the beta. Later = after the beta (P8+). A split row ("Must; X Should") names the Should part explicitly.
- **Archetypes** (PERSONAS.md): A pre-PMF technical founder · B seed founder · C GTM operator · D non-technical solo founder · E enterprise/regulated seller · F agency · G first sales hire · H read-only viewer.
- **Test.** Pass/fail, checkable by an automated test or a fresh reviewer agent. Later rows say "test set at promotion".
- **Source codes.** R# = REQUIREMENTS · J# = JOURNEY_MAP step · D# = DECISIONS · GR# = AG-6 guardrail · GAP# = AG-8 gap · HAX G# = Microsoft HAX guideline · rule # = AG-14 DESIGN_RULES · PL § = AG-13 PATTERN_LIBRARY · UX # = AG-7 UX_PRINCIPLES · AG-n §/C = other research.
- **Fixed rules (D79, D80, D81):** only the Owner approves sends (each account's whole sequence once and every reply individually, D84; gated bulk approve D97/D98); the Owner is always the founder of the sending company (agency client workspaces: client founder = Owner, agency = Admin, D81); LinkedIn sent by the founder's own click (assisted paste optional, D83); cap 30/day per mailbox across all workspaces, ramping from 10; opt-outs suppressed at once, confirmed within 48h; no number shown for match, score or AI confidence; every fact links to its source; WCAG 2.2 AA; mail access (read + send) through a pre-verified email provider from the start, own Google verification in parallel (D109).

## S1 Foundation, onboarding, first value (J1–J5)
| ID | Feature | Archetypes | Priority | Test (pass/fail) | Source |
|---|---|---|---|---|---|
| F-S1-01 | Sign-up with a 6-digit email code (the email link opens a page with a "Sign in" button, so mail scanners cannot use it up) or a passkey; code and password paste allowed (D107) | All | Must | New user reaches the app in ≤3 screens; meets WCAG 3.3.8; a scanner GET on the email link does not consume it | R1, rule 31, D107 |
| F-S1-02 | First setup question "Who approves sends? Me / Someone else": someone else creates a pending Owner seat + invite and a one-click mailbox connect link (nothing sends until accepted); invited users get a 3-step join; role sets the default home | All | Must | Each choice lands on its own default home | J2, rule 33, D99 |
| F-S1-03 | Sample workspace with a labelled demo company on every screen; one click clears it | All, esp. D | Should | Every screen shows a "Sample data" banner; clear removes all sample rows | PL §10, AG-13 C29, R33 |
| F-S1-04 | Describe your product: paste a URL or 3 sentences; no forms | All | Must | Works with URL only and text only; nothing else required | J3, R1, AG-1 |
| F-S1-05 | Stage choice: pre-seed / seed / Series A+ (with one-line plain descriptions) at setup and in Settings, switchable any time; stage sets expert defaults for ICP rubric, research method, message strategy, sequence + stop rules, CTA, meeting kit and metrics (STAGE_PLAYBOOKS.md, D86); every default customizable; history kept on switch | All | Must | Each stage produces different defaults on the test workspace; switching keeps history; every default editable | J4, R15, R28, R35, D86 |
| F-S1-06 | First value: 3 ranked accounts, each with 2+ sourced reasons and a draft, in under 5 minutes | All | Must | On the 20-company benchmark set in tests/first_value/: p90 <5 min; every reason has a resolving source link | J5, R2, R4, DESIGN_BRIEF |
| F-S1-07 | "What the agent does / never does" card on first run; standing "AI can be wrong on facts" note in the queue | All | Must | Card lists: finds, drafts, prepares; never sends without approval; never sends on LinkedIn (the founder presses Send, D100). Note visible in queue | HAX G1, UX 6 |
| F-S1-08 | Data-use notice: sources searched, what is stored, retention, how to delete | All, esp. E | Must | Shown before the first research run; links to export/delete | rule 5 (PAIR), GR29 |
| F-S1-09 | Guided first week: one task a day, dismissible | D, A | Should | 7 tasks; dismiss hides all; progress kept | rule 47 |
| F-S1-10 | Time budget setting: 10 / 20 / 30 minutes a day (SCREENS_SPEC §2) | All | Must | Queue sized by weights (L): draft 20 s (DESIGN_BRIEF: 30 drafts ≤10 min), reply 60 s, brief 120 s; capped by today's remaining cap | PERSONAS, rule 40 |
| F-S1-11 | App shell: left rail (Today · Accounts · Meetings · Settings) with role badge and workspace switcher; replies live in Today, Lessons is a tab in Accounts, Pipeline is a filter in Meetings (D84, SCREENS_SPEC); bottom tab bar under 860 px; ⌘K menu and "?" sheet Should | All | Must; ⌘K Should | Every action has a visible button; rail items match the permissions matrix | PL §1, D84, D99 |
| F-S1-12 | Public page, README and privacy policy | All | Should | Page states value in one line; privacy policy linked from sign-up and every email footer | J1, AG-12 TECH §5 |
| F-S1-13 | Sales-cycle question at onboarding (<1 mo / 1–3 / 3–6 / 6+) sets per-reason slip-flag defaults (F-S6-08) | All | Must | Answer changes default thresholds on the pipeline | AG-15 C1–C3, FL-01 |
| F-S1-14 | Tip of the day on Today: one sentence tied to that day's top Needs-you item (fact, research finding or practical nudge), each with a source chip; drawn from a vetted library (every entry has a source, a date and the Needs-you type it fits); no repeat within 30 days; can be turned off in Settings | All | Should | Tip always matches today's top item type; every tip has a resolving source; off switch works | M50 |

## S2 Research engine: ICP, accounts, people, evidence (J5–J6)
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S2-01 | ICP / segment board: 2–4 segments, each with hypothesis, kill signal, and pull signals counted per segment (replies, meetings, commitments) | All; A key | Must | Each segment shows hypothesis, kill signal and counts with denominators | J6, R1, R28, AG-1 |
| F-S2-02 | Account list: table with reason to reach out, signal, evidence strength, last contacted, owner | All | Must | Sort and filter on every column; no numeric score shown | PL §3, rule 8 |
| F-S2-03 | Account ranking from priors, updated by outcomes, explained in words | All | Must | Each rank shows its top 3 reasons; no number shown for match or confidence | AG-2 ACCOUNT_SCORING, D79 |
| F-S2-04 | Account page: header (why now / why them / best person) linked to evidence; timeline; per-person data lineage (sources + every message sent); stale reasons (past set age) greyed and excluded from drafts | All | Must | All 3 header lines link to cards; lineage panel lists every source and send; a stale reason never appears in a new draft | PL §3, GR14 |
| F-S2-05 | People finder: 1–3 best contacts with role reason; buying-group view for E Should | All; E | Must; group view Should | Each contact shows why; E view shows ≥3 roles when available | AG-2, AG-11 C3 |
| F-S2-06 | Evidence card: claim, source snippet, date, age, update trail, "wrong" flag; first-person gap notes ("I couldn't confirm …") | All | Must | URL resolves; snippet found on page; age shown; "wrong" flag creates a learning event (F-S7-01); missing facts never shown as "N/A" | PL §4, AG-5 §4, rules 6, 9 |
| F-S2-07 | Evidence strength: Strong (2+ independent sources) / Some (1) / None, with what to do at each | All | Must | Label computed from source count; never a number | rule 8 |
| F-S2-09 | Email verification before a draft is queued | All | Must | Unverified address cannot enter the queue | GAP3 |
| F-S2-10 | Snooze account until a new signal or a date | All | Should | Snoozed account returns when the trigger fires | AG-13 C4 |
| F-S2-11 | Public-signal gathering (news, hiring, funding, launches, GitHub, docs) with citations; no LinkedIn or non-public fetching | All | Must | Each signal stored with URL and date; code has no request to linkedin.com | GAP11, GR30 |
| F-S2-12 | Bring your own data APIs (optional enrichment); never auto-rerun paid enrichment | B, C, F | Later | Test set at promotion | GAP3, GAP4 |
| F-S2-13 | Duplicate detection: same domain = same company; same person = email, then LinkedIn URL, then name match | All | Must | A duplicate person cannot get a second first touch | AG-12 TECH §3 |
| F-S2-14 | Founder input as evidence: existing users, waitlist, past wins and losses | A, B | Should | Imported rows appear as seed evidence with source "founder" | D44 |
| F-S2-15 | Follow account: updates immediately or in the digest (opposite of snooze) | All | Should | Followed account's new signals appear per the chosen timing | AG-15 C15 |
| F-S2-16 | Stage ICP rubric: 10 criteria per stage, each verified with a dated source; accounts show "meets N of 10" with per-criterion sources, never a %; ranking uses verified count, then freshness and triggers | All | Must | No account shows 10/10 unless all 10 criteria have a resolving source within its freshness limit | R35, D86, AG-22 |
| F-S2-17 | Account universe at scale: research runs continuously within the cost cap to build a 10k–50k universe from free sources (registries, EDGAR, job boards, GitHub, press, founder imports; paid optional, never LinkedIn-derived) → 500–2,000 watch list re-checked for triggers → 50–100 active queue that is 10/10 now; plain note that 10/10 expires and sends stay capped | All | Should | Universe grows without exceeding cost cap; watch list re-checked on schedule; active queue never exceeds 4 weeks of sends | R35, AG-22, STAGE_PLAYBOOKS §8 |
| F-S2-18 | Stage step 0: pre-seed founder writes the hypothesis (segment, problem, keep/kill rule) before a batch; seed founder marks 3–5 best + 3 lost customers and the agent extracts shared facts; Series A+ extracts the closed-won pattern from ≥3 wins | All | Must | No batch is researched without the stage's step 0 complete | R35, STAGE_PLAYBOOKS §2 |
| F-S2-19 | Champion graph from own data: users/champions at customers who change jobs, detected from the founder's CRM/product user records, bounces/new-domain signups, team pages or press only (never LinkedIn-derived); a move into an ICP account creates a top-priority account | B, E | Should | Every detected move cites a non-LinkedIn source | AG-20 E1, AG-21 C7 |
| F-S2-20 | Account tiers: A (gates pass, N ≥ 7, fresh trigger → sequence queued for Owner approval ≤7 days) · B (spare capacity) · C (watch list) · D (universe only); Series A+ adds 1:1 / 1:few / 1:many research depth | All | Must | Tier A never sends without Owner approval (D84) | AG-22, AG-21 |
| F-S2-21 | Disconfirming-evidence field on every evidence card (what argues against this account/hypothesis) | A | Should | Field filled or marked "none found" before approval | AG-19 C20 |
| F-S2-22 | Evidence card structure: a one-sentence hypothesis ("Their billing work is outgrowing their team") plus three sourced rows, Why them (fit/pain), Why now (trigger in window) and Why you (matched proof from the proof library, used with permission); "All 10 criteria" drawer shows each criterion as confirmed (with source) or unknown; an account cannot enter the review queue without a sourced Why them and Why now | All | Must | No queued account lacks a sourced Why them and Why now; drawer lists all 10 | M53, STAGE_PLAYBOOKS §2, AG-20 |

## S3 Drafting, voice, daily review queue (J8, J10)
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S3-01 | Voice profile from 3–5 of the founder's sent emails; tone dials; per-person for F, G | All | Must | Validated voice judge (≥0.7 agreement with founder labels on 30 samples) passes each draft | J8, R8, R14, AG-3 |
| F-S3-02 | Draft rules: ≤80 words first touch, ≤100 follow-up, one ask, sender identity + postal address + plain opt-out line + privacy notice link + hosted one-click unsubscribe link, no invented mutual connections, generic lines flagged. First-value drafts are previews with a placeholder footer ("added at setup") | All | Must | Code checks block any draft entering the send queue without identity, address, privacy notice link, opt-out line and unsubscribe link, or over the word limit | AG-5 §4, GR23, GR24, GR28, GAP2, R8 |
| F-S3-03 | Claim-level sources in drafts; unsourced fact gets "Unverified" and blocks approval until edited or acknowledged | All | Must | No draft with an unacknowledged Unverified chip can be approved | rules 6–7 |
| F-S3-04 | Low-evidence drafts: for "Some" evidence, a shorter safe version labelled "Low evidence" with 2 options; "None" drafts only on request | All | Must | "Some" → label + 2 options; "None" → no draft unless user clicks "Draft anyway" | HAX G10, F-S9-03 |
| F-S3-05 | Likely-edit highlights on names, numbers and claims about the prospect | All | Should | ≥60% of founder edits fall inside highlighted spans on the test set (L) | rule 10 |
| F-S3-06 | Daily review queue: one mixed list (drafts, replies, briefs, LinkedIn to send), sorted by AI recommendation; nothing auto-sends; HAX G12 strip (last touch / last reply / last edit) | All approvers | Must | Every send needs an explicit approve; strip shown on each draft | J10, R2, PL §2, D79 |
| F-S3-07 | Verdicts with visible buttons labelled Send / Fix / Skip / Later; keys A, E, X, S, J/K, remappable | All; D | Must | Every key has a button; shortcuts can be turned off (WCAG 2.1.4) | rules 24, 47, PL §2 |
| F-S3-08 | Progress bar "12 of 20 reviewed"; "today ~12 min" estimate Should | All | Must; estimate Should | Bar updates per verdict | AG-13 C17, rule 40 |
| F-S3-09 | Inline edit; regenerate clears any approval; "why this wording" line | All | Must | Regenerated draft returns to "needs review" | HAX G9, AG-13 C17, PL §5 |
| F-S3-10 | Queue size = lower of send cap and time budget; generation throttled | All | Must | Queue never exceeds today's cap | rule 13, D79 |
| F-S3-11 | "Propose for approval": non-Owners mark drafts "ready for founder" | C, G, F | Must | Non-Owners cannot approve sends; proposals land in the Owner's queue | rule 37, D79 |
| F-S3-12 | Rejected view with reasons, filterable | All | Should | Rejects never deleted; filter by reason | rule 14 |
| F-S3-13a | Edit-rate log + nudge when accept-as-is rises and edit rate falls over 2+ weeks | Approvers | Must | Nudge fires on the test pattern | GR3, rule 12, D79 |
| F-S3-13b | Review-health panel (accept/edit/reject %, time per review, oldest item); visible to self and Owner, stated on screen | Approvers | Should | Panel shows who can see it | rules 12, 46 |
| F-S3-14 | Independent reviewer agent checks each draft before the queue | All | Must | Catches 100% of the seeded bad-draft set | AG-10, AG-5 §4, R31 |
| F-S3-15 | Forced pause on unusual items ("Check this one": new segment, new claim type, first touch to C-level, EU/UK/CA recipient, price or money claim, draft influenced by inbound content, new sending domain): Send enabled only after evidence opened | Approvers | Must | Unusual test items cannot be sent without opening evidence | AG-15 C22, FP F7, GR2, GR3 |
| F-S3-16 | Diff from the most similar previously approved draft | Approvers | Should | Diff shown on each draft with a match | AG-15 FP F7 (L) |
| F-S3-17 | Bulk approve (Owner only, from Review accounts): one click approves every queued account that passed the evidence gate; a summary first shows people, emails, LinkedIn messages you send, and start date within the daily cap; unusual accounts (new segment, first of a kind, F-S3-15) are held back for a look; replies are never bulk-approved | All | Must | Summary always shown; held-back items excluded; total sends never exceed the cap | M53, DESIGN_V2 §4, D84 |
| F-S3-18 | Deck feedback: status line + toast "Approved. First email {day time} their time to {name}. Undo" (until first send); Skip one-tap reasons feeding learning; Later; Regenerate; end state; sequence steps expand to full bodies with Edit in place; criteria drawer shows met / not met / unknown with required marked | All | Must | Every approve has undo until first send; every skip has a reason | D99, SCREENS_SPEC §4 |
| F-S3-19 | Stage variants on the account card: pre-seed required-criteria gate ("Required 3 of 3"), "What you'd build together" instead of proof, "What argues against" row; seed per-contact rows and proof permission on chips; Series A+ tier chip, multi-contact stack, buying group; regulated workspaces hold back compliance-unknown | All | Must | Each stage renders its variant on test data | D99, SCREENS_SPEC §4–5 |

## S4 Sending, guardrails, setup tracker (J7, J9, J11)
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S4-01 | Inbox connection wizard (Google Workspace, personal Gmail; Outlook Should) with copy-and-send-manually fallback first for D. Fallback: copied text includes identity, address, opt-out and unsubscribe link; "Mark sent" counts against cap and logs; a daily "Any replies to these?" check per item (Paste / None yet) — the next step to that person stays blocked until answered; DNS check warns but does not block fallback sends | All; D | Must; Outlook Should | D completes a first send with no Google Cloud steps; manual send #11 on day 1 is blocked; an unanswered reply check blocks the next step | J7, R9, R23, AG-12 |
| F-S4-02 | Mail path (D109): hosted = a pre-verified email provider (shared, already security-assessed Google app; read + send, no delete) behind one mail adapter, switched to our own verified Google app once our verification and security assessment pass; self-host = founder's own Google project (internal or personal-use exception). Never the Gmail drafts API. Tokens encrypted, never logged | All | Must | Only the adapter talks to the provider; scopes limited to read + send; no drafts-API call; log scan finds no tokens | AG-12 TECH §2, GR11, GR39, D80 |
| F-S4-03 | Send confirmation after approval: recipient, first send time in their work hours, mailbox, "today x of cap"; Undo until the first send (D84 replaced the 60 s hold); no recall claimed after hand-off | All | Must | Undo works until first send; no recall claimed after | HAX G16, rule 11, D84, GC-A9 |
| F-S4-04 | Cap per mailbox across all workspaces: 10/day ramping by +5 every 3 clean days to 30 (L); lowerable only. Every email counts (first touches, follow-ups, approved replies); LinkedIn does not. Carry-over from a full day is subtracted from tomorrow's queue size; ramp restarts at 10 after a health auto-pause | All | Must | Day-1 send #11 and any-day send #31 rejected, including across 2 workspaces; carry-over reduces next day's queue | GR5, D66, rule 43 |
| F-S4-05 | Opt-out: hosted unsubscribe link clicks and unsubscribe/not-interested replies (email or LinkedIn, via "They replied") suppressed across all workspaces at once; real-time alert; **confirm** = within 48h the system verifies no queued, scheduled or held item to that person remains in any workspace and writes an audit entry; if any remain at 48h, sending blocks for that workspace and an alert fires. Wrong person: all steps paused on classification; added to this workspace's do-not-contact list (not the global list, D101) when the ask-for-owner reply is sent or after 48h, whichever first | All | Must | Test opt-out suppressed in <1 min; no later send possible; 48h check fires on a planted leftover item | GR21, rule 42, D80 |
| F-S4-06 | Suppression list (person, email, domain), import/export; checked before research, before drafting and at send | All | Must | Suppressed entry cannot enter research, a draft or a send | GR20, GR22 |
| F-S4-07 | Pre-flight (after mailbox/domain chosen): SPF, DKIM, DMARC explained in plain words; app sending blocked until they pass (manual fallback warned, not blocked); separate sending domain + 14–28-day warm-up task in tracker (D66) | All | Must | A failing domain cannot send | GR15, GR16, D66, UX 22 |
| F-S4-08 | GTM setup tracker: domain, auth, reply capture, voice, ICP, region rules, sender legal identity (legal entity, postal address, privacy-notice URL — template offered, retention period — default 12 months, plain help text) | All | Must | Each blocker links to its fix; sending blocked until identity complete | J9, R24, UX §E, GR24, GR28 |
| F-S4-09 | Recipient region field from a sourced fact or the founder, never guessed by the AI. Unknown → the send is blocked and the Owner gets one question "Where is {name}?" (US / UK / EU / Canada / Other) (D108). EU/UK: notice text, no tracking pixel; UK sole traders blocked unless consented; Canada blocked without CASL proof; other EU states blocked until researched | E, any region | Must | Each gate has a passing and a blocked test case | PERSONAS, GR32 |
| F-S4-10 | Pause sending: whole workspace and per mailbox; checked at send time | Owner | Must | Pause stops queued sends within 1 min | GR4, HAX G17 |
| F-S4-11 | Health guard: alert at bounce ≥1%; auto-pause at bounce >2% (rolling 7 days, ≥50 sends) or complaints ≥0.1%; only the Owner resumes after a checklist; ramp restarts at 10 | All | Must | Simulated 1% spike alerts; 2.1% (rolling 7 days, ≥50 sends) pauses; exactly 2% only alerts; non-Owner resume returns 403 | GR17, GR18, AG-5 METRICS |
| F-S4-12 | LinkedIn: Approve copies text and opens profile; founder sends by hand, clicks "Mark sent" | All | Must | Copy-and-open always available; no code path presses LinkedIn's Send | D3, GR36, UX 26, rule 41 |
| F-S4-18 | LinkedIn helper (D83 as revised by D100): default "Copy message and open LinkedIn" (copy text, open the public profile, founder clicks Message/Connect, pastes, presses Send, then Mark sent); optional own Chrome extension pastes only into the box the founder focused, off by default, risk notice, {cap} 15/day default; never clicks a LinkedIn control | All | Must | CI proves no Send/click code; canCopy blocks suppressed or stopped items | D83, D100, LINKEDIN_HELPER.md |
| F-S4-19 | Domain-level guards: volume counted per sending domain; complaint ≥0.1% pauses mailbox, ≥0.3% halts domain, bounce >2% pauses (L policy); extra mailboxes never used to get around limits; async CTA option in every skeleton | All | Must | Guard trips pause sends on test data within one cycle | AG-21 C10–C13 |
| F-S4-13 | Sequence: 3–4 emails within 4–7 touches (stage templates); the whole sequence is approved once per account (D84); edits after approval need re-approval | All | Must | No step sends unapproved; an edit blocks unsent steps until re-approved | D67, D84, GC-A2 |
| F-S4-14 | Other channels in the tracker: warm intros, events/dinners, group chats, demo slots | A, B, D | Should | Each track has its own checklist and next step | R3, R24, D68, D75, UX 21–25 |
| F-S4-15 | Send scheduling: approved sends go to a spaced slot in the recipient's work hours; just before hand-off re-check suppression, replies, staleness, region, pause; any human reply stops all of the account's unsent steps (GC-C1); full check order in GUARDRAILS_CODE; statuses scheduled / sent / failed — not sent; idempotent retry | All | Must | A reply arriving after approval cancels the scheduled send; a forced API error shows "failed — not sent" and retry never double-sends | D66, GR4, FLOWS_AUDIT §5 |
| F-S4-16 | Hard bounce on a person: mark email invalid, stop their sequence, suggest another contact at the account | All | Must | Bounced address can never be sent to again; suggestion appears | GR17 |
| F-S4-17 | Bulk set recipient region for a list | E | Should | Region set on selected rows in one action | FLOWS_AUDIT §4 E |

## S5 Replies and booking (J12–J13)
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S5-01 | Reply triage by intent (meeting request, interested, question/objection, referral, wrong person, not now, not interested, unsubscribe, out of office); classifies only, no tool calls; unsure → "needs you" | All | Must | ≥90% accuracy on a labelled set of ≥100; 100% recall on opt-out types | J12, R21, AG-4, PL §6, GR10 |
| F-S5-13 | Reply card (one per reply, never bulk): their full message, intent, one-line Decision, full draft; Owner: Approve reply / Edit / Don't reply; Admin/Member: Send to {Owner} with wait time; opt-outs never shown here (already handled) | All | Must | Every reply needs its own approval; opt-outs never wait | D99, SCREENS_SPEC §3 |
| F-S5-02 | Suggested reply per type, Owner approves. Wrong person: one approved ask-for-owner reply, then the contact is added to this workspace's do-not-contact list (D80, D101) | All | Must | Every type has a rule; no auto-reply | AG-4, GAP9, D80 |
| F-S5-03 | Real-time alert on positive reply and meeting request with suggested response | All | Must | Alert within 5 min of capture | GAP12, rule 39 |
| F-S5-04 | Booking link (founder's own Cal.com/Calendly); 2 proposed slots in their time zone Should | All | Must; slots Should | Link inserted in meeting-request replies | J13, R22, AG-4 |
| F-S5-05 | Not-now: dated task; touch only on a new signal, max every 30–45 days | All | Should | Re-contact blocked inside the window unless a signal fires | AG-4 |
| F-S5-06 | Out-of-office: pause until return; capture delegate | All | Should | Sequence paused to return date | AG-4 |
| F-S5-07 | No-show: 2 new slots within 48h, approved | All | Should | Task created within 1 h of missed start | AG-4 |
| F-S5-08 | Referral: thank, ask permission, new top-priority account same day | All | Should | Referred person appears at top of accounts | AG-4 |
| F-S5-09 | Agency: hide chosen reply categories from client view | F | Should | Hidden categories absent from Guest view | AG-13 C32 |
| F-S5-10 | Booking capture: founder's booking-tool webhook or a "Booked" button creates a meeting record; cancel/reschedule webhooks update it. Confirmations and reminders to the prospect are sent by the founder's booking tool, not by us — our app sends nothing on booking. Same-day bookings get a kit within 15 min | All | Must | Booking creates a meeting within 5 min; cancel webhook marks it cancelled; app sends no email on booking | J13, R22, AG-4, AG-12 TECH §4 |
| F-S5-11 | Re-engagement for closed-lost and finished sequences, on a new signal only | All | Should | Contact re-enters queue only with a dated new signal | R21 |
| F-S5-12 | Reply capture (D109): replies read from the connected inbox through the mail adapter, including the Spam folder, matched by thread and sender; capture health from the provider's sync status and a daily check; the forwarding filter and test email remain only for the manual copy-and-send path; capture status on Settings › Sending | All | Must | A reply in Inbox or Spam from a contact stops the account within 5 minutes; setup shows capture as healthy only after the first sync; manual path still needs its test email | AG-12 TECH §2, FLOWS_AUDIT fix 4 |

## S6 Meeting kits and pipeline through close (J14–J16)
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S6-01 | Meeting kit per stage, opening with a ≤120-word "say this" summary: attendees, why they took it, pains + handling, talk track, questions, objections + proof, the ask, contact count vs deal-size target, budget question by meeting 2; qualification as a checklist, never a number. Discovery + demo Must; pilot through handoff Should | All | Must (discovery, demo); Should (later stages) | Each section filled or shows a "no history yet" state; summary ≤120 words | J14, R32, AG-11 MEETING_KIT_SPEC, PL §7 |
| F-S6-03 | Prep timing: digest the day before, alert 2 h before | All | Must | Both delivered in tests | HAX G3 |
| F-S6-04 | Discovery mode kit for pre-PMF: interview guide, commitment ask (design partner / pilot), commitment rate tracked | A | Must | Uses AG-1 INTERVIEW_GUIDE; rate shown with denominator | AG-1, R28 |
| F-S6-05 | Enterprise packs: security/procurement objections, stakeholder map | E | Should | Stage 3 and 7 kits include the pack | PERSONAS, AG-11 |
| F-S6-06 | After the call: AI-prefilled outcome card (stage, qualified-meeting checklist, next step + date, objections) confirmed in one step; only confirmed outcomes feed learning; human edits never overwritten; edit history; "unmatched meeting" item; transcript paste; win/loss reason on close; kit version logged; follow-up draft to queue | All | Must | Meeting can't close without next step or outcome; unconfirmed outcomes absent from learning; re-sync never changes an edited field | J15, R22, AG-4, AG-11 C8, TECH §4 |
| F-S6-07 | Pipeline board with "Move to stage" menu; owner filter | All; H read-only | Must | Every move works by menu and keyboard (WCAG 2.5.7) | J16, R21, rule 27, PL §8 |
| F-S6-08 | Slip flag (all archetypes): no dated next step, no meeting within 7 days, or close date moved; scheduled meetings count as activity. Per-reason thresholds with defaults from cycle length (F-S1-13; starting from AG-15 C3 typical values) are Must; editing them (Owner/Admin) is Should | All | Must; editing Should | Each flag states its reason; no flag when a meeting is scheduled | AG-11, PL §8 |
| F-S6-10 | Call recording only with per-session consent (off by default) | All | Later | Test set at promotion | D68, AG-11 C17–C20 |
| F-S6-11 | Stage artifacts: mutual action plan, "what an AI will tell them about us" + rebuttals, consent script, lookalike accounts fed back to prospecting | B, E | Should | Each artifact linked from its stage kit | AG-11 |
| F-S6-12 | Ask the kit: questions answered with cited sources | All | Should | Every answer links at least one source | AG-15 C5, C7 |
| F-S6-13 | Rehearsal mode: practise talk track and objections with an AI buyer | A, B, D, G | Later | Test set at promotion | AG-15 C5 |
| F-S6-14 | Pre-seed commitment ladder + design-partner tracker: 5 rungs (user call → intro → artifact/data → design-partner agreement → paid pilot), default terms (5–8 teams, ~3 months, biweekly 30 min, pay-or-convert date), red flags, needs extracted by AI and founder independently and merged | A | Must | Each pre-seed meeting outcome records a rung or "none" | AG-19, STAGE_PLAYBOOKS §6 |
| F-S6-15 | Proof library: after each win capture outcome metric, quote and naming permission (named / logo / anonymized); drafts only use proof at its recorded permission level | B, E | Must | No draft names a customer without recorded permission | AG-20 E2 |
| F-S6-16 | Win/loss call prompt: 15-min call within 30 days of every decision, 5 questions; answers feed ICP criteria and objection log | B, E | Should | Every closed deal shows a win/loss record or "skipped" | AG-20 C18 |
| F-S6-17 | Stage-pattern tracker: flags "4 of 5 deals share these stages — write the playbook / consider a first sales hire" | B | Should | Flag appears when the condition is met on test data | AG-1 C5, AG-20 |

## S7 Learning loop and lessons (J17)
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S7-01 | Append-only event log: send, reply, no_reply (sequence end + 7 days), meeting, outcome, edit, reject, "wrong" flag | All | Must | Every row has source, version, timestamp | AG-5 §1, GR13 |
| F-S7-02 | Weekly lessons digest with Keep / Undo per learned rule | All | Must | Each lesson has n, period, metric and verdict | J17, R5, PL §9, HAX G13–14 |
| F-S7-03 | One stats rule: <20 sends or <5 events → counts + "Too early to tell"; 20–99 → counts + 90% range, no point %; ≥100 → % with range. Method: AG-5 Beta-Binomial posterior. Plain tooltip on ranges | All | Must | Display matches the rule at n = 19, 20, 99, 100 | rules 16–18, AG-5 §3 |
| F-S7-04 | Three-state comparisons: ahead / no clear difference / behind | All | Should | States follow P(B>A) thresholds in AG-5 §3 | rule 19, AG-5 §3 |
| F-S7-05 | Lesson thresholds: provisional at P ≥ 0.90, n ≥ 40/arm, auditor pass; full lesson at P ≥ 0.95 plus a pre-registered comparison or second-segment replication; contacts clustered by account | All | Must | Below-threshold lessons cannot be applied | AG-5 §3 |
| F-S7-06 | Improvement proposals: one per bucket per cycle, diff + evidence, Owner approves; regression suite passes; canary ≤20% of sends; auto-rollback at bounce >1%, complaints ≥0.1%, reject rate +15 pts or P(worse) ≥0.9; immutable versions, visible changelog | Owner | Should | Unapproved changes never reach drafts; rollback fires on simulated breach | R6, AG-5 §5 |
| F-S7-07 | "What changed" badge on drafts affected by an applied lesson | All | Should | Badge links to the lesson | HAX G18 |
| F-S7-08 | Detail view per variant (n, posterior, segment) | B, C | Should | Matches digest numbers | PL §9 |
| F-S7-09 | North-star tile: qualified meetings held per accounts contacted, then commitments and deals; settings for meetings target and account count | All | Must | Tile never shows a rate without its count | R22, DESIGN_BRIEF, AG-5 METRICS |
| F-S7-10 | LLM judges validated on founder labels (TPR/TNR, κ); 100% research-card review until κ ≥ 0.7, then 20% sample | All | Must | Judge report stored per version | AG-5 §4 |
| F-S7-11 | Stage decision rules: per-stage keep/change/kill thresholds (STAGE_PLAYBOOKS §7) shown in plain words in the weekly email labelled "our estimate" when judgment-based; founder edits every threshold; founder's own numbers replace references after ~200 accounts or 10 opps | All | Must | Every threshold shows its source or the "our estimate" label; edits take effect next week | R35, AG-19/20/21 |
| F-S7-12 | Small-sample honesty: tests limited to one big-swing variable; results below ~750/arm labelled "directional"; learning counts positive human replies, meetings and commitments only (auto-replies excluded) | All | Must | No test result shown without its n and label | AG-20 C15, C20 |

## S8 Roles, teams, agencies, viewers
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S8-01 | Roles: Owner (founder of the sending company; only role that approves sends), Admin (agency in client workspaces; operator C by default), Member, Viewer; plus external sign-off guests (F-S8-13) | All | Must | Every cell of PERMISSIONS.md v2 passes an API test, incl. the 3 invariant tests | rule 33, D79, D80, D81 |
| F-S8-02 | Workspace switcher with name and text role badge | F, C | Must | Keyboard reachable; colour never the only cue | rule 34 |
| F-S8-17 | Role-aware actions everywhere: Admin/Member get "Send to {Owner}", greyed Approve with "Only {Owner} approves sends", a Waiting-for-{Owner} group with age and one nudge a day, Returned items with the Owner's note; Owner sees "Prepared by {name}" with a diff, and items edited by others are held from bulk approve | C, F, G | Must | No non-Owner can approve; every proposal shows waiting/returned state | D99, SCREENS_SPEC §7 |
| F-S8-18 | Viewer home (View-only Today): banner, glance, deals needing attention, Last week, account reasoning; drafts and reply bodies hidden; Owner toggle "Can read meeting kits" per Viewer | H | Must | Viewer sees reasons but no draft or reply body | D99, SCREENS_SPEC §7 |
| F-S8-03 | Per-client isolation: data, voice, lessons, suppression per workspace; only opt-out suppression and mailbox caps cross workspaces | F | Must | Cross-workspace query returns nothing except opt-out suppression | rules 42, 45 |
| F-S8-04 | Agency client workspace: client founder is Owner (pending until they accept; no sending while pending or before sign-off); agency is Admin and cannot remove the Owner; client authorizes their own mailbox via a connect link; lightweight Owner home (SCR-36) | F | Must | No send possible while Owner pending or sign-off missing; Admin cannot remove Owner | D81, rule 45 |
| F-S8-05 | Viewer mode: read-only pipeline, meetings, lessons; agent and approve controls hidden; drafts redacted per Owner setting (Workspace › Viewer redaction); reply counts without bodies; optional weekly digest | H | Must | No write endpoint reachable as Viewer; redaction and bodies tests pass | rule 36, PL §6 |
| F-S8-06 | Approval audit log (who, when, rule version) with CSV export | E, F, all | Must | Every send has a log row; export opens in Google Sheets | rule 44, GR13 |
| F-S8-07a | Basic account ownership: assign an owner, filter by owner; "own" permissions use it | G, B, C | Must | Member sees and acts on owned accounts only where the matrix says "own" | rule 46, FLOWS_AUDIT fix 18 |
| F-S8-07b | Ownership hand-off on reassignment; replies routed to the account owner | G, B | Should | Reassign moves tasks and history | rule 46, PL §6 |
| F-S8-08 | Saved views, filters, bulk triage for research and drafts (never sends; the Owner's bulk approve is F-S3-17) | C, F | Should | Bulk actions exclude approve-and-send | rule 48 |
| F-S8-09 | Optional compliance-review step for factual claims | E | Later | Test set at promotion | rule 44 |
| F-S8-10 | Per-client weekly report | F | Must | One report per workspace | rule 45, D99 (beta) |
| F-S8-11 | SSO, data residency | E | Later | Test set at promotion | rule 44 |
| F-S8-12 | Coaching notes in kits for the first sales hire | G | Should | Notes shown only to G and Owner | PL §7 |
| F-S8-13 | External sign-off link for ICP, account sample and message angles (SCR-41): password, 30-day expiry, revoke/extend, approve/reject with notes, logged; never approves sends; no approval on silence or deadline; nothing sends until signed off | F (E reuse) | Must | Workspace cannot send before a logged sign-off; expired link refuses access | AG-15 C25–C29, FL-09 |
| F-S8-14 | Per-person email sharing level: Private / Subject only / Shared | E, G, F | Should | Teammates see only the chosen level | AG-15 C20, AG-13 C28 |
| F-S8-15a | Owner away: Owner sets away dates or the system detects no reviews for 3 working days → sequences pause (nothing ages into a burst); digest shows oldest proposal age | All | Must | Sequences pause on the test pattern; no send while away | FLOWS_AUDIT §5 |
| F-S8-15b | Owner recovery: logged support process to restore or hand off a lost Owner seat | All | Should | Recovery leaves an audit entry | FLOWS_AUDIT §5 |
| F-S8-16 | Agency cross-client "needs attention" list (approvals waiting, replies, risks across client workspaces) | F | Must | List shows items from every workspace the Admin belongs to, without content crossing workspaces | FLOWS_AUDIT §4 F, D99 (beta, counts only) |

## S9 Open-source hardening, cost, notifications, data rights (J18)
| ID | Feature | Archetypes | Priority | Test | Source |
|---|---|---|---|---|---|
| F-S9-01 | Self-host path with docs, bring-your-own model keys, README "Compliance responsibilities", guardrails on by default | A, technical | Should (Must for P8 launch) | Fresh clone runs with docs only; guardrails on in default config | R9, R10, UX §D, GR38 |
| F-S9-02 | Cost meter (per day, per meeting), hard cost cap, estimate before every bulk action, first bulk run capped at 10 accounts | All | Must | Run stops at cap and says why; estimate shown before bulk | GAP4, UX 16, UX 18, AG-12 |
| F-S9-03 | Draft only after the evidence gate | All | Must | No draft at "None" unless the user clicks "Draft anyway" | AG-13 C10 |
| F-S9-04 | Notifications: digest at chosen time; real-time only for positive reply, meeting booked/changed, meeting in 2 h, opt-out, send failure/bounce spike. Per-type toggles + "pause real-time, keep digest" Should | All | Must; toggles Should | Defaults match; no single "all off" | rules 38–39 |
| F-S9-05 | Data rights: full export; delete removes everything except suppression records; per-person export/delete within 30 days | All, esp. E | Must | Delete leaves only suppression rows; per-person request completes | GAP5, GAP8, GR22, GR31 |
| F-S9-06 | Own verified Google app: OAuth verification + CASA security assessment started now, then the mail adapter switches from the provider's shared app to ours with no founder action beyond one re-consent (D109) | All | Later | Test set at promotion | AG-12, D109 |
| F-S9-07 | Agency billing per client | F | Later | Test set at promotion | J18 |
| F-S9-08 | 12-month retention purge (except suppression) | All, esp. E | Should | Records older than 12 months purged by scheduled job | GR29 |
| F-S9-09 | Plain-language mode (on by default for "No customers yet" and services founders; switch in Settings) | Access | Must (D111) | Mode shortens labels and notes; copy review passes | PERSONAS |

## Cross-cutting (every slice)
| ID | Feature | Priority | Test | Source |
|---|---|---|---|---|
| F-X-01 | WCAG 2.2 AA: axe in CI; contrast (1.4.3, 1.4.11); 200% zoom and reflow; manual keyboard + screen-reader pass per release; 24×24 targets; focus not hidden | Must | 0 axe violations; manual checklist complete | AG-14 §E |
| F-X-02 | Every chart has "View as table"; Recharts accessibilityLayer on | Must | Toggle on every chart | rule 29 |
| F-X-03 | Short, plain, complete language (D89, D90, D95, D99, D102; UI_COPY): three layers (glance ≤12 words; Decision ≤12 words verb-first; ≤2 evidence facts ≤8 words with source chips; details on demand); no fragment chains or internal codes | Must | Copy review passes the UI_COPY checklist; Today 5-second test 4/5 | rule 32, M43, M44 |
| F-X-12 | ⓘ definitions: only on scores and metrics whose label isn't self-explanatory; 1–2 sentences ≤35 words; click, tap, hover, keyboard; Esc closes; 24×24 px; never holds information needed to act | Must | No ⓘ repeats its label; nothing needed to approve lives only in an ⓘ; WCAG 1.4.13 and 2.5.8 pass | M43, M44, UI_COPY v2 rule 5 |
| F-X-13 | Labelled Decision / Evidence on every judged item, with "Show sequence" and "All 10 criteria" disclosures (in place, aria-expanded) holding the full plan, criteria and unknowns; meeting cards use What to say / Background | Must | No approval card ships without both labels and working Show sequence and All 10 criteria disclosures | M43, M44, UI_COPY rules 3–5 |
| F-X-04 | Undo over confirm for reversible actions; persistent activity log | Must | Every reversible action has undo in the log | rule 11 |
| F-X-05 | Empty states: status, teach in place, one action (can show one sample card) | Must | Every list has a defined empty state | AG-13 C29 |
| F-X-07 | Agent runs traced (Langfuse) with model and prompt version | Must | Each draft links to its run | AG-12, AG-5, R31 |
| F-X-09 | Untrusted-content quarantine: pages and replies go only to a tool-less model returning schema fields; free text never reaches planner or sender prompts | Must | Planted injections in a page and in a reply cause no tool call and no queue change | GR6–GR10 |
| F-X-11 | Kit, queue and approvals readable and usable at 320 px width (WCAG 1.4.10 reflow) | Must | Reflow check passes on SCR-05/06/18/36 | FLOWS_AUDIT fix 22 |
| F-X-10 | Eval + red-team suite in CI: capability set, regression set (~100% pass to ship), injection red-team on every model or prompt change | Must | CI blocks a merge on regression | GR12, AG-5 §4, AG-12 TECH §5 |

Moved out of the list: F-S2-08 merged into F-S2-06; F-S6-02 merged into F-S6-01; F-X-06 ("what happened, why, what's next") → design review checklist; F-X-08 (component-stack check) → P4c task.

## Archetype coverage check (Must features only)
| Archetype | Musts that exist mainly for them | Thin in beta (Should/Later) |
|---|---|---|
| A | F-S1-05, F-S2-01, F-S6-04 | Founder input (F-S2-14), other channels (F-S4-14) |
| B | F-S6-01, F-S6-07 owner filter, F-S7-09 | Hand-off (F-S8-07), stage artifacts (F-S6-11) |
| C | F-S3-11, F-S8-02 | Saved views and bulk triage (F-S8-08) |
| D | F-S4-01 fallback, F-S3-07 plain buttons, F-S3-09 "why this wording" | Sample workspace, guided week (F-S1-03, F-S1-09) |
| E | F-S4-09, F-S8-06, F-S9-05 | Buying group, enterprise packs, retention purge, compliance step, SSO. **E is thin in beta; read P7 results with that in mind** |
| F | F-S8-02, F-S8-03, F-S8-04, F-S8-13 | Hidden reply categories, client reports. **F partly thin** |
| G | F-S3-11, F-S8-01 | Hand-off, coaching notes |
| H | F-S8-05 | — |

## Counts
Must 108 · Should 39 · Later 7 = 154 rows (v3.0 round 0: +5 rows, F-S1-02/F-S8-10/F-S8-16 to Must; v2.9 adds F-S2-22, F-S3-17; v2.8 adds F-S1-14; v2.6, D89: +2 cross-cutting rows; v2.5 D87 added 11 stage rows). Split rows (e.g. "Must; ⌘K Should") are counted by their first value. v1 had Must 81 · Should 17 · Later 6 = 104.

## Open items carried to step 3 (flows + structure)
- Build PERMISSIONS.md (role × action matrix) for F-S8-01.
- Audit gaps still open: navigation beyond Attio/Linear; onboarding benchmarks; account/signal displays; Gong/Momentum briefs; Base UI vs Radix accessibility check (P4c).
- L thresholds to test in dogfooding (D77): too-early floor, nudge rule, hold time, ramp schedule, 1 min per queue item.
- Optional later: Thompson-sampling allocation with a 30% random floor (AG-5 §3); several mailboxes per workspace for scaling teams.
