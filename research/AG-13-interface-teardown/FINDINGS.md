# AG-13 Interface teardown — Findings
> Serves: R2, R29, R30, R33 · Run: 2026-11-30 · Calls used: 43/45 (WebSearch + WebFetch)

Key to labels: High* = vendor's own docs about its own UI. L = my judgment. Patterns are described in my own words; no designs copied.

## Conclusions
1. **Navigation: a left sidebar ordered by work, with objects below. Add a command menu and keyboard jumps.** Attio puts its work areas at the top (Home, Search, Inbox, Tasks…). Below them sit Favorites, Records (all-object pages) and Lists. Cmd+K opens 30+ quick actions, "/" searches, and single keys create things [C1–C3]. Linear uses two-key jumps such as G then T [C5]. For us (L): Today/Queue → Replies → Accounts → Pipeline → Meetings → Lessons, then Settings at the bottom. Per-user favorites hold saved views.
2. **Review queue: one decision per item from a small, fixed set of verdicts on number keys. Snooze must come back when something new happens.** Linear Triage has Accept (1), Decline (2), Duplicate (3) and Snooze (H). Snooze hides an item until a set time or new activity, whichever comes first [C4]. GitHub's verdicts are Comment / Approve / Request changes [C16]. For us (L): Approve & send · Edit · Reject with reason · Snooze until signal.
3. **Pre-sort the queue by the AI's recommendation, and keep a decision log on every item.** Ramp's Policy Agent splits work into "approval recommended / review recommended / rejection recommended" sections. Each item logs the rationale, the policy text it cited, which policy version was used, updates when new evidence arrives, human overrides, and thumbs-up/down [C13–C15]. Clay's research agents store reasoning with each field they fill [C11]. Rule: no draft or evidence card without its "why" and its source.
4. **Set autonomy per action. Default to human approval and let the AI hand back items it is unsure about.** Instantly's reply agent has a human-approval mode (recommended at first) and an Autopilot mode. Autopilot pauses for review when product information is missing or context is unclear, and shows the reason [C6–C7]. Ramp lets admins auto-approve by amount or category. When policy wording is unclear, it marks more items for review [C14]. Artisan advertises approve-first or fully autonomous sending [C24, vendor claim on G2]. LinkedIn stays manual for us anyway.
5. **Batch the review, then submit it once. Show progress.** In GitHub, comments stay private drafts until you submit the review. Files marked "viewed" collapse and fill a progress bar, and the mark clears if the file changes [C16–C17]. For us (L): a "12 of 20 reviewed" bar fits the ≤20-minute daily budget. If an approved draft gets re-generated, its approval is cleared.
6. **Expect rubber-stamping and design against it.** In a randomized study (n=2,784), making people correct flagged AI errors lowered engagement and raised acceptance of wrong suggestions. Users who liked AI over-relied on it [C18]. Banking and aviation reporting describe the same complacency when a system is usually right [C19]. Mitigation (L, untested): sort by confidence so humans spend their attention on low-confidence items; every send still needs founder approval (project rule). Ask for a one-tap reason on reject rather than a full rewrite. Spot-checks and edit-rate tracking are untested judgment (see AG-14 for review-health evidence).
7. **Split the inbox by urgency and let users filter.** Superhuman's splits act like saved searches, and items leave once done [C8]. Linear added a separate "Priority" tab next to "Other" in Sept 2026, with user-set sources and filters [C9]. Replies to triage first: interested / meeting request / objection / out-of-office / not interested (L).
8. **Stale-deal flags: a time limit per stage, a colored card, cleared by scheduling a next step.** Pipedrive marks a deal red past a per-stage idle limit. Scheduling an activity or editing the deal clears it. Future-scheduled activities don't count toward the limit, which is a known false-positive source [C20–C21]. Gong shows 8 named warnings on open deals: no activity, ghosted, overdue, not enough contacts, no power, pricing not mentioned, red flag, stalled in stage. Each can be switched on or off, and the time before a warning triggers can be customised (the page does not say this is per warning) [C22]. For us: use named reasons, not a black-box score.
9. **Meeting kit layout.** HubSpot's pre-meeting view has: meeting details, attendees, internal notes, agent outreach history, pain points each with a suggested response, recent page visits, and the last 5 activities with summaries. Pain points are blank when there is no history, so plan the "no data yet" state. After the meeting come next steps (follow-up email or task), notes, transcript and an outcome field [C23]. Add (L): talk track, objections + proof, and the ask for each deal stage.
10. **Lessons screen: show n and label results by evidence strength.** lemlist says wait for 100–200 leads per version. A gap under 10% may be chance, 10–30% is a likely winner, over 30% is clear. Choosing a winner is permanent, and lemlist says to wait rather than lock in the wrong version [C25–C26]. For us (L): show n, a "directional / likely / clear" badge, and never auto-apply a lesson below a threshold.
11. **Onboarding: connect email and calendar first, auto-build records, and make empty states useful.** After sync, Attio auto-creates and links People/Company records, enriches them from public data, and shows relationship strength. Users choose how much email is shared (metadata / subject / full) [C27–C28]. NN/g says an empty state should report status, teach in place, and give a direct action such as "load sample data" [C29]. For us (L): a sample workspace for the demo company before any connection.
12. **Settings: separate what you can see, edit and send, and scope each one.** HubSpot scopes View as all / team / owned, and Edit, Delete, Merge and Communicate as all / team / owned / none; Create is on or off. Approvals are switched on per tool [C30–C31]. Smartlead's client portal shows each client only their own campaigns and inboxes, can hide chosen reply categories, and shows a company name set when the client is added; white-labelling was not confirmed [C32]. Ramp shows AI recommendations only to admins and owners by default (admins can widen this to all reviewers); employees never see them [C15]. For us (L): the role decides which queues and verdicts a user gets. A viewer or client sees outcomes, not the raw AI recommendations.
13. **Charge-per-draft pricing makes rejects expensive.** Instantly bills 5 credits per generated reply whether it is sent, edited or ignored [C10]. HubSpot charges credits per lead that receives generated outreach [C12]. (L) Generate drafts only for accounts whose evidence already passed a gate.

## Claims table
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Attio sidebar: work areas (Home, Search, Inbox, Tasks, Notes, Emails, Calls, Reports, Sequences, Workflows), then Favorites, Records, Lists, Chats | S1 | undated (fetched 2026-11-30) | T1 vendor | — | Stated | High* |
| C2 | Attio: Cmd/Ctrl+K quick actions (30+), "/" search, single-key create (n note, t task, c email), "?" for shortcuts | S1 | undated | T1 | — | Stated | High* |
| C3 | Attio favorites are personal folders not shown to teammates; lists show 6 by default with sort options | S1 | undated | T1 | — | Stated | High* |
| C4 | Linear Triage: Accept(1)/Decline(2)/Duplicate(3 or MM)/Snooze(H); snooze lasts until a set time or new activity | S2 | current docs | T1 | — | Stated | High* |
| C5 | Linear: G-then-T keyboard jump to Triage; rotating triage responsibility; AI suggests assignee/labels/duplicates (Triage Intelligence and rotation need Business/Enterprise) | S2 | current docs | T1 | — | Stated | High* |
| C6 | Instantly reply agent: human-approval mode recommended first, Autopilot later; Autopilot (Hyper Growth plan or higher) pauses on missing information, unclear context or low confidence and shows the reason | S3 | current docs | T1 | — | Stated | High* |
| C7 | Instantly: drafts with attachments can't be approved in Slack and need Unibox; escalations show in Slack, Activity and Unibox | S3 | current docs | T1 | — | Stated | High* |
| C8 | Superhuman splits work like saved searches; built-in and custom; done items leave the split | S4 | current docs | T1 | — | Stated | High* |
| C9 | Linear added an inbox "Priority" tab with user-set sources/filters ("Other" appears only in screenshot alt text) | S21 | 2026-09-03 | T1 | — | Stated | High* |
| C10 | Instantly charges 5 credits per generated reply, sent or not; monthly credit cap stops auto-replies | S3 | current docs | T1 | — | Stated | High* |
| C11 | Clay account research agents store reasoning with each field (what they read, why a value changed) | S11 | undated | T1 | — | Stated | High* |
| C12 | HubSpot prospecting agent: outreach queue table shows suggested contacts, intent signals, reasons to reach out, last contacted, plays; edit / regenerate / regenerate all; credits per lead | S5 | 2026-11-16 | T1 | — | Stated | High* |
| C13 | Ramp Policy Agent sorts items into approve-recommended / review-recommended / reject-recommended sections | S13 | undated | T1 | — | Stated | High* |
| C14 | Ramp logs rationale, cited policy text, policy version, updates on new evidence, overrides, thumbs feedback; auto-approve thresholds; unclear policy → more items sent to review | S13 | undated | T1 | — | Stated | High* |
| C15 | Ramp recommendations visible only to admins/owners by default; admins can widen to all reviewers; employees never see them | S13 | undated | T1 | — | Stated | High* |
| C16 | GitHub review: pending comments private until submitted; verdict Comment/Approve/Request changes; suggested edits the author can accept | S16 | current docs | T1 | — | Stated | High* |
| C17 | GitHub: "viewed" files collapse and fill a progress bar; the mark clears if the file changes | S16 | current docs | T1 | — | Stated | High* |
| C18 | Requiring corrections lowered engagement and raised acceptance of wrong AI suggestions; AI-favorable users over-relied | S14 | 2025-09-10 | T1 academic (preprint) | 2,784 people, randomized | Stated | Med (single study, not yet peer-reviewed) |
| C19 | Reviewers grow complacent with usually-right automation (aviation/health precedent; NASA 2002 cited) | S22 | 2026-06-04 | T3 press | expert quotes, no new data | Stated | Med (one press piece + one unreviewed preprint C18; AG-14 C13 adds peer evidence) |
| C20 | Pipedrive: per-stage idle-day limit turns the deal card red; cleared by scheduling an activity or editing the deal | S8 | undated | T1 | — | Stated | High* |
| C21 | Pipedrive: future-scheduled activities don't count, so deals with distant follow-ups can turn red falsely | S8 | undated | T1 | — | Stated | High* |
| C22 | Gong AI Deal Monitor: 8 warning types on open deals, each switchable; trigger time customisable (not stated as per-warning); shown on deal/forecast boards | S6 | current docs | T1 | — | Stated | High* |
| C23 | HubSpot meeting prep sections (details, attendees, internal notes, agent history, pain points + suggested response, page visits, last 5 activities); post-meeting next steps/notes/outcome; pain points blank with no history; outcome edited in the Schedule tab | S12 | 2026-08-20 | T1 | — | Stated | High* |
| C24 | Artisan advertises approve-first or fully autonomous sending, with banned phrases and escalation rules | S7 | fetched 2026-11-30 | T2 vendor text on G2 | rating 4.3, 70 reviews | Stated (vendor claim) | Med |
| C25 | lemlist: wait for 100–200 leads per version; <10% gap may be chance; 10–30% likely; >30% clear | S17 | "updated recently" | T1 | — | Stated (relative gap, not a significance test) | Med (High* that lemlist says this; Med that the thresholds are valid) |
| C26 | lemlist: winner choice is permanent; says to wait rather than lock in the wrong version | S17 | as above | T1 | — | Stated | High* |
| C27 | Attio email/calendar sync auto-creates, links and enriches People/Company records, shows relationship strength | S18 | undated | T1 | — | Stated | High* |
| C28 | Attio email sharing levels: metadata only / + subject / full | S18 | undated | T1 | — | Stated | High* |
| C29 | Empty states should report status, teach in place, and give a direct action (e.g., load sample data) | S10 | 2021-09-19 | T1 research firm | — | Stated | Med (strong source, but one source and dated) |
| C30 | HubSpot record access: View all/team/owned; Edit, Delete, Merge, Communicate all/team/owned/none; Create on/off | S19 | 2026-11-13 | T1 | — | Stated | High* |
| C31 | HubSpot approvals are switched on per tool (emails, quotes, exports, social, KB) | S19 | 2026-11-13 | T1 | — | Stated | High* |
| C32 | Smartlead client portal: per-client campaigns/inboxes only, full vs limited access, can hide reply categories, shows company name set at client creation (white-label not confirmed) | S9 | undated | T1 | — | Stated | High* |
| C33 | Attio G2 complaints: reporting/dashboards, workflow building, import previews, AI on custom fields | S20 | fetched 2026-11-30 | T3 | rating 4.3, 599 reviews (themes, no counts) | Stated | Med |
| C34 | Instantly: users praise the clean UI but report bugs and analytics that don't update | S15 | 2025-10-08, edited 2026-09-27 | T4 (competitor-adjacent blog) | no counts | Stated | Low |
| C35 | Cross-tool pattern: decision queue + small verdict set + rationale per item (Linear, Ramp, GitHub, HubSpot) | S2, S13, S16, S5 | — | T1 ×4 independent | — | Inferred | High |
| C36 | Pipedrive and Gong both flag stale/at-risk deals with named, adjustable flags (descriptive; effectiveness not shown) | S8, S6 | — | T1 ×2 | — | Inferred | High |

Note: "T1" for vendor help docs here means "vendor's own docs" and supports High* scope only (claims about the vendor's own product).

## Exploration (off-brief findings that change strategy)
- **Finance approvals (Ramp) fit us best.** It has 3-way AI pre-sorting, cited policy + version, and logged overrides and feedback. Our equivalent: the founder's ICP/messaging rules act as the "policy", each draft cites which rule and which evidence it used, and overrides train the model [C13–C15]. (L)
- **From code review:** private batched drafts, plus a "viewed" mark that clears when the content changes [C16–C17]. This keeps approvals honest after the AI re-generates a draft. (L)
- **Snooze-until-new-signal** from Linear [C4] fits accounts that are not ready yet: resurface when a trigger fires, not on a date. (L)

## Surprises
- Instantly suggests not limiting its agent to certain labels, because it may miss important conversations (S3).
- lemlist's winner choice cannot be undone, and its rule uses relative gaps, not statistical significance [C25–C26].
- Instantly charges for AI drafts that are never sent [C10]; HubSpot charges per lead that receives generated outreach [C12].

## What would change our strategy
- Evidence that batch-approve (approve all in a bucket) raises error rates more than per-item review. Then drop bulk approve on sends.
- If founders reject most first-week drafts, pricing or compute per draft becomes a reason to gate drafting harder.
- A study showing that visible AI reasoning increases over-trust. Then show the rationale only after the user decides, or on demand.

## Unanswered / weak
- Audit coverage gaps (carry into P4b): Q1 navigation evidence covers only Attio and Linear (HubSpot, Apollo, Clay, Folk, Twenty unchecked; no small-team evidence); Q3 signal/evidence display lacks Common Room, UserGems, Apollo; Q4 lacks Gong/Fathom/Momentum briefs and Attio/HubSpot deal boards; Q5 lacks Clay, Notion AI, Linear, Instantly onboarding; Q6 is lemlist only; Q7 lacks Attio permissions and named-approver routing evidence.
- Gong's 8 warning names are recorded as a description of the source; the product must define its own reasons, not reuse that list.
- Not checked: Twenty, Folk, Apollo account pages, Common Room, UserGems, AiSDR, 11x, Instantly analytics, Notion AI / Linear onboarding, Momentum/Fathom briefs (Momentum has an "account briefs" doc page that was not fetched).
- Gong's deal warnings page failed to load; C22 comes from the AI Deal Monitor page instead.
- No review counts on "unified inbox overload" or "dashboards nobody uses". Complaint evidence is thin (C33 themes only, C34 T4).
- Keyboard shortcuts for Superhuman splits and Ramp bulk approve: not documented on the pages fetched.
