# Information architecture (P4b step 3)
> Purpose: what the product tracks, how it's organised, how people move around, and every screen · Load: warm · Updated: 2026-12-01 (v2 after FLOWS_AUDIT) · Format: D78 step 3 — object model → sitemap → navigation → screen list
> **Superseded where it conflicts (D99, round 0):** current source of truth is DESIGN_V2.md + SCREENS_SPEC.md + DECISIONS D84–D99. In particular: approval is per account once plus every reply (D84, bulk approve D97/D98, no hold); navigation is 3 screens + Settings (D84); stages are pre-seed / seed / Series A+ (D86); the founder or client founder is Owner, set by the first setup question (SCREENS_SPEC §2); lessons live in the weekly email and the Last week card/Lessons tab (SCREENS_SPEC §6).

> Inputs: FEATURES.md v2.2 (F-IDs), JOURNEY_MAP (J#), PERSONAS (A–H), AG-13 PATTERN_LIBRARY (PL §), AG-14 DESIGN_RULES (rule #), D79, D80, D81. Flows live in FLOWS.md; who can do what lives in PERMISSIONS.md.

## 1. Object model (what the product tracks)
| Object | What it is | Key fields | Belongs to / links to | F-IDs |
|---|---|---|---|---|
| Workspace | One company's outbound (an agency has one per client) | name, mode (discovery/pipeline), sales-cycle length, slip thresholds, region defaults, legal identity, Viewer redaction setting, agency-managed flag, Owner seat status (active/pending), sign-off status, away dates | has Members, Mailboxes, everything below | F-S8-02/03 |
| Member | A person with a role in a workspace | role (Owner/Admin/Member/Viewer), voice profile (+ named editors), time budget, delegated non-send rights | Workspace | F-S8-01 |
| Mailbox | A connected sending address | domain, authorized by (must be the Owner), auth status, reply-capture status, health rates (bounce, complaints), warm-up status, daily cap, ramp day, paused | Workspace(s); cap counted across all | F-S4-01/02/04/07 |
| Product profile | What the company sells | URL, description, stage | Workspace | F-S1-04/05 |
| Segment | An ICP hypothesis | hypothesis, kill signal, pull counts, status (testing / keep / kill) | Workspace; has Accounts | F-S2-01 |
| Account | A target company | domain, reasons, evidence strength, owner, snooze, status | Segment; has People, Evidence, Deals | F-S2-02–04, 13 |
| Person | A contact at an account | role reason, email (verified / invalid after hard bounce), region, consent flag (UK sole trader), suppression state | Account; has Drafts, Replies | F-S2-05, 09, 13 |
| Signal | A dated public event (funding, hire, launch…) | type, URL, date | Account | F-S2-11 |
| Evidence card | A sourced claim used to rank or write | claim, snippet, URL, date, age, update trail, "wrong" flag | Account/Person; cited by Drafts, Kits | F-S2-06/07 |
| Draft | A proposed email or LinkedIn message | channel, body, cited evidence, rule used, status (preview / needs review / ready for founder / approved / held / scheduled / sent / failed — not sent / blocked — setup or region / rejected), reviewer pass, unusual flag | Person; Sequence step | F-S3-* |
| Sequence | The planned touches to one person | steps (3–4 emails in 4–7 touches), state | Person | F-S4-13 |
| Send | A message that left (or was marked sent by hand) | mailbox, time, path (gmail.send / manual / LinkedIn by hand), idempotency key, reply-check answer (manual) | Draft; every email counts toward the mailbox cap; LinkedIn does not | F-S4-03/04/12 |
| Reply | An inbound response | intent, suggested reply, status | Person; may create Meeting or Suppression | F-S5-01/02 |
| Meeting | A booked call | time, attendees, stage, status (booked / rescheduled / cancelled / held / no-show / unmatched), kit version, notes/transcript, outcome (confirmed or not), checklist, next step, commitment | Account/Deal | F-S5-10, F-S6-06 |
| Meeting kit | Prep for one meeting | say-this summary, sections per stage | Meeting; cites Evidence | F-S6-01/04/05 |
| Deal | An opportunity moving through stages | stage, owner, next step date, close date, slip flag + reason, win/loss reason | Account | F-S6-07/08 |
| Event | Append-only log row of anything that happened | type, actor, version, timestamp | Everything | F-S7-01 |
| Lesson | A learned rule with evidence | n, period, metric, verdict, status (provisional/full), Keep/Undo | Segment/variant | F-S7-02–05 |
| Proposal | A suggested change to how drafts are made | diff, evidence, canary, status | Lesson | F-S7-06 |
| Suppression entry | Do-not-contact (person/email/domain) | reason, source reply, 48h countdown | Global for opt-outs; workspace otherwise | F-S4-05/06 |
| Setup item | A blocker in the GTM setup tracker | type, status, fix link | Workspace | F-S4-08 |
| Audit entry | Who approved/sent/changed what | actor, rule version, time | Workspace | F-S8-06 |
| Task | A dated to-do created by the system or a person | type (not-now, no-show, warm-up, outcome reminder, unmatched reply/meeting, reply check), due, owner | Any object | F-S5-05/07, F-S4-01, F-S6-06 |
| Commitment | A pre-PMF yes (design partner / pilot / none) | type, date, meeting | Meeting, Segment | F-S6-04 |
| Sign-off | External approval of ICP, account sample, angles | shared Drive file, expiry, decisions + notes (D660) | Workspace | F-S8-13 |
| Invitation | Pending seat (incl. pending Owner) | role, email, expiry | Workspace | F-S8-01/04 |
| Data request | Data-subject access/delete | person, type, received date, 30-day due, status | Workspace | F-S9-05 |
| Notification preference | Per user digest time and real-time list | settings | Member | F-S9-04 |
| Cost run | One research/draft run and its cost | tokens, $ , cap state | Workspace | F-S9-02 |

Rule: every screen is a view of these objects. No screen stores data that isn't one of them.

## 2. Modes
- **Discovery mode (A, pre-PMF):** Pipeline shows Contacted → Conversation held → Commitment (design partner / pilot) → Pipeline deal (segments are a filter, not a stage). Switching to pipeline mode keeps commitments and segment counts; commitments become deals at Discovery. North-star tile = commitments per accounts contacted. Kits default to discovery interview guide.
- **Pipeline mode (B–H):** Pipeline shows deal stages Discovery → Demo → Technical/security → Pilot → Proposal → Negotiation → Procurement/legal → Close → Handoff (AG-11). North-star = qualified meetings held per accounts contacted, then deals.
- Switch in Settings → Workspace; history is kept (F-S1-05).

## 3. Sitemap
```
Sign-up → Onboarding (describe product → stage → first value → connect inbox later)
App
├─ Today ............ daily queue (drafts · replies to answer · meeting briefs · LinkedIn to send), progress bar, send meter
├─ Replies .......... split by intent: Needs you · Meeting requests · Interested · Questions · Referrals · Not now · Out of office · Opted out
├─ Accounts ......... Segments board · Account list · Account page (→ People, Evidence, Timeline, Lineage) · Snoozed (Should) · Rejected drafts (Should)
├─ Pipeline ......... Board (mode-specific stages) · Deal page
├─ Meetings ......... Upcoming · Meeting kit · After the call · Past
├─ Lessons .......... Weekly digest · North-star tile · Variant detail (Should) · Proposals (Should) · Changelog
└─ Settings
   ├─ Workspace (name, mode, time budget, region defaults)
   ├─ Setup tracker (domain/auth, legal identity, voice, ICP, regions, other channels)
   ├─ Sending (mailboxes, caps + ramp, pause, sequences, booking link)
   ├─ Voice (profiles per person, tone dials)
   ├─ Do-not-contact (suppression list, import/export)
   ├─ Members & roles
   ├─ Notifications (digest time, real-time list)
   ├─ Cost (meter, cap)
   ├─ Data & privacy (export, delete, per-person requests, retention)
   └─ Audit log (export)
Sign-off page (external, SCR-41)
Global: workspace switcher (top-left) · ⌘K (Should) · "?" shortcuts (Should) · activity log with undo · pause-all
```

## 4. Navigation rules
1. Left sidebar (F-S1-11), work areas in daily order: Today · Replies · Accounts · Pipeline · Meetings · Lessons; Settings pinned at the bottom (PL §1).
2. Each sidebar item shows a count only when action is needed (e.g., "Replies 3"), never vanity totals.
3. Every action has a visible button; keys are shortcuts, not the only way (rule 47, F-S3-07).
4. Breadcrumb on detail pages: Accounts › Acme › Jane Doe. Back returns to the same list position and filters.
5. Workspace name + text role badge always visible top-left; page title includes workspace (rule 34).
6. Sticky queue header (progress bar, send meter, pause) must not cover the focused item (WCAG 2.4.11).
7. Deep links: every object has a URL so alerts and digests open the exact item.

## 5. Home screen by role and mode
| Who | Lands on | Why |
|---|---|---|
| Owner (A, B, D, E, founder in C's workspace) | Today | Approvals are the daily job |
| Admin: operator (C, Admin by default) | Today, filtered to "my drafts + proposals" | Runs setup and drafts; Owner approves |
| Member: sales hire (G) | Today, filtered to owned accounts | Drafts and proposes; Owner approves |
| Agency (F, Admin in each client workspace) | Workspace switcher → cross-client "needs attention" (Should) or a client's Today | Many clients |
| Owner of an agency-managed workspace (client founder) | Lightweight Owner home SCR-36: approvals, replies, kits, weekly report | Minimal surface; full app one click away |
| Sign-off guest | SCR-41 sign-off page only | External, no account |
| Viewer (H) | Pipeline (read-only) + Lessons digest | Outcomes at a glance |
| New user before first value | Onboarding | First value <5 min |

## 6. Screen list
| SCR | Screen | Purpose | Key F-IDs | J# | Roles that see it |
|---|---|---|---|---|---|
| SCR-01 | Sign-up | Account creation | F-S1-01, F-S1-02 | J2 | All |
| SCR-02 | Describe product | URL or 3 sentences | F-S1-04 | J3 | Owner, Admin |
| SCR-03 | Stage check | Pick mode + sales cycle | F-S1-05, F-S1-13 | J4 | Owner, Admin |
| SCR-04 | First value | 3 ranked accounts + evidence + preview draft; "what the agent does" card; data-use notice | F-S1-06/07/08, F-S2-07 | J5 | Owner, Admin, Member |
| SCR-05 | Today (daily queue) | Review drafts, replies, briefs, LinkedIn; progress; send meter; health banners; empty states | F-S1-11, F-S3-06–11, F-S4-03/04/11/12, F-S8-15a, F-X-05 | J10 | Owner (approve), Admin, Member (propose) |
| SCR-06 | Draft review panel | Draft + cited evidence + strength label + why-this-wording + verdict buttons + G12 strip + reviewer pass + "Check this one" | F-S3-02–05/09/14/15, F-S2-06/07, F-S9-03 | J10 | as SCR-05 |
| SCR-07 | Send confirmation / hold | Recipient, mailbox, cap, 60 s hold, scheduled slot | F-S4-03, F-S4-15 | J11 | Owner |
| SCR-08 | LinkedIn send helper | Copy text, open profile, Mark sent, "They replied on LinkedIn" | F-S4-12, F-S4-05 | J11 | Owner (Mark replied: Owner, Admin, Member own) |
| SCR-09 | Manual send helper (fallback) | Copy text with footer, Mark sent, daily "Any replies to these?" | F-S4-01 | J7, J11 | Owner |
| SCR-10 | Replies | Intent splits, suggested reply, propose/approve; "no replies yet" vs "reply capture off" states | F-S5-01–09 | J12 | Owner (approve), Admin and Member own (propose), Viewer (counts only) |
| SCR-11 | Segments board | ICP hypotheses, kill signals, pull counts | F-S2-01 | J6 | All (Viewer read-only) |
| SCR-12 | Account list | Sortable table, filters, owner filter, snooze (date), bulk region | F-S2-02/03/07/10, F-S8-07a, F-S4-17 | J5–J6 | All |
| SCR-13 | Account page | Header, people, evidence, signals, timeline, lineage | F-S2-04/05/06/11, F-S9-03 | J6 | All (Viewer: no reasoning/drafts) |
| SCR-14 | Person panel | Role reason, verified email, region, sequence (stop), replies, lineage, suppression state | F-S2-05/09/13, F-S4-09/13/16 | J6 | as SCR-13 |
| SCR-15 | Pipeline board | Mode-specific stages, move menu, owner filter, slip flags, table view | F-S6-07/08, F-X-02 | J16 | All (Viewer read-only) |
| SCR-16 | Deal page | Stage history, next step, meetings, stakeholders, artifacts | F-S6-05/06/11 | J15–J16 | All (Viewer read-only) |
| SCR-17 | Meetings list | Upcoming / past, prep status | F-S5-10, F-S6-03 | J13–J14 | All |
| SCR-18 | Meeting kit | Say-this summary + stage sections; no-history state; 320 px reflow | F-S6-01/04/05, F-S8-12, F-X-11 | J14 | Owner, Admin, Member; Viewer agenda only |
| SCR-19 | After the call | Outcome, checklist, next step, notes/transcript, win/loss, follow-up draft | F-S6-06 | J15 | Owner, Admin, Member |
| SCR-20 | Lessons digest | Weekly lessons, thresholds, Keep/Undo, north-star tile, table view | F-S7-02/03/05/09, F-X-02 | J17 | All read; Keep/Undo Owner (or delegated Admin) |
| SCR-21 | Variant detail | n, posterior, segment, comparisons | F-S7-04/08 | J17 | Owner, Admin, Member |
| SCR-22 | Proposals | Diff, evidence, canary, approve | F-S7-06/07 | J17 | Owner |
| SCR-23 | Rejected drafts | Filter by reason | F-S3-12 | J10 | Owner, Admin, Member |
| SCR-24 | Review health | Accept/edit/reject, nudge | F-S3-13a/b | J10 | Self + Owner |
| SCR-25 | Settings › Workspace | Mode, cycle length + slip thresholds, regions, Viewer redaction, away dates; own time budget | F-S1-05/10/13, F-S4-09, F-S6-08, F-S8-05, F-S8-15a | J4 | Owner, Admin; Member own time budget |
| SCR-26 | Settings › Setup tracker | Blockers incl. legal identity (template, defaults), auth, reply capture, other channels | F-S4-07/08/14, F-S5-12 | J9 | Owner, Admin |
| SCR-27 | Settings › Sending | Mailboxes (authorize: Owner; connect link: Admin), reply-capture status + test, health, caps/ramp, pause/resume, sequences, booking link | F-S4-01/02/04/10/11/13, F-S5-04/10/12 | J7, J11 | Owner; Admin lowers cap, pauses, sends connect link |
| SCR-28 | Settings › Voice | Profiles, tone dials, named editors | F-S3-01 | J8 | Owner, Admin; Member own profile or named editor |
| SCR-29 | Settings › Do-not-contact | Suppression list, 48h confirm status | F-S4-05/06 | J11 | Owner, Admin; Member add only |
| SCR-30 | Settings › Members & roles | Invite, roles, ownership hand-off | F-S8-01/07 | J18 | Owner, Admin |
| SCR-31 | Settings › Notifications | Digest time, real-time list | F-S9-04 | — | Each user (own) |
| SCR-32 | Settings › Cost | Meter, cap, bulk estimate | F-S9-02 | J18 | Owner, Admin |
| SCR-33 | Settings › Data & privacy | Export, delete, log per-person requests (30-day clock), retention | F-S9-05/08, F-S1-08 | — | Owner; Admin logs requests |
| SCR-34 | Settings › Audit log | Approvals, sends, changes; CSV export | F-S8-06 | — | Owner, Admin |
| SCR-35 | Workspace switcher | Change workspace; "New client workspace" (agency-managed); isolation | F-S8-02/03/04 | J18 | Anyone in 2+ workspaces; create: Owner, Admin |
| SCR-36 | Lightweight Owner home (agency-managed) | Client founder's approvals, replies, kits, weekly report; no recommendation buckets | F-S8-04/10 | — | Owner of agency-managed workspace |
| SCR-37 | Viewer home | Read-only pipeline + lessons + optional digest | F-S8-05 | J16–J17 | Viewer |
| SCR-38 | Activity log | Every action with undo; event log view | F-X-04, F-S7-01 | — | All (own actions; Owner all) |
| SCR-39 | Daily digest (email/in-app) | Today's estimate, prep for tomorrow, changes | F-S9-04, F-S6-03, F-S7-07 | — | All |
| SCR-40 | Public page + README + privacy policy | Explain value, policies | F-S1-12, F-S9-01 | J1 | Public |
| SCR-41 | Sign-off page (external link) | Approve/reject ICP, account sample, angles with notes | F-S8-13 | — | Sign-off guest |
| SCR-37b | Cross-client attention (Should) | Approvals, replies, risks across client workspaces | F-S8-16 | — | Agency Admin |

Should-only screens (built during beta, R34): SCR-21, SCR-22, SCR-23, SCR-24 panel part, SCR-36 report part, SCR-37b, plus Should sections inside other screens (listed per F-ID in FEATURES.md). In the sitemap, Accounts › Snoozed (until signal) and Rejected drafts are Should.

## 7. Coverage check
- Every Must F-ID appears on at least one screen or flow: checked by script (FLOWS_AUDIT). Non-UI Musts (back-end, CI, cross-cutting): F-S7-10, F-X-01, F-X-03, F-X-07, F-X-09, F-X-10.
- Every journey step J1–J18 has a screen: J1 SCR-40 · J2 SCR-01 · J3 SCR-02 · J4 SCR-03 · J5 SCR-04 · J6 SCR-11–14 · J7 SCR-27/09 · J8 SCR-28 · J9 SCR-26 · J10 SCR-05/06 · J11 SCR-07/08/09 · J12 SCR-10 · J13 SCR-17 · J14 SCR-18 · J15 SCR-19 · J16 SCR-15/16 · J17 SCR-20 · J18 SCR-30/32/35.
