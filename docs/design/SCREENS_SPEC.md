# Screens spec: what each screen shows, by stage and role
> Purpose: the build reference for screen content and states (fills the gaps found in round 0, D99). Visual components follow style-preview-v11.html, tokens.css and UI_COPY.md · Load: warm · Updated: 2026-12-01 · Governs over IA.md and FLOWS.md where they conflict

## 0. Roles, at a glance
| Role | Who | Can approve sends/replies | Primary action on a prepared account |
|---|---|---|---|
| Owner | The founder (client founder in agency workspaces, D81) | Yes, the only one | Approve |
| Admin | Agency or chief of staff (C, F) | No | Send to {Owner} |
| Member | First sales hire (G) | No | Send to {Owner} |
| Viewer | Co-founder or investor (H) | No | None (view only) |

A role badge in words (for example "Admin") sits next to the workspace name at the top of the rail, and the page title is "{Workspace} · Today".

## 1. Today
Order, top to bottom. A section is hidden when it is empty, except Needs you, which shows "All clear" when there is nothing in it.

1. **Header.** It shows:
   - the date eyebrow and the Tip of the day (§8)
   - the stage chip "Seed · change", which opens Settings → Basics → Stage
   - the stage goal: pre-seed "Commitments this month 2 / 3", seed and Series A+ "Meetings this week 2 / 3"

   Viewers see no tip.
2. **Blockers** appear only when something stops sending. The panel is headed "Nothing can send yet" (or "Sending paused") and lists each step with a status and one action. Examples:
   - "Dana accepts the Owner invite · Waiting 2 days · Resend link"
   - "Mailbox connected · Not yet · Send connect link"
   - "Replies captured · Not seen yet · Check now"
   - "Complaint rate high · Paused · See why"
3. **Since you left** is one muted line, shown after 4 or more hours away: "Since yesterday: 1 reply, 5 new accounts, 1 meeting booked."
4. **Needs you** is a strip of 4 cells, numbered in urgency order. Each cell has a label, a number, a status line with an icon, one action and an ⓘ. Only the most urgent cell gets the "Do first" tag and a blue button; the others get text links.
   - **Replies.** Number: how many need you. The status line names the person ("Jane Doe replied 40 min ago"). Action: Review reply.
   - **LinkedIn to send.** Number: messages to paste. Status: "You press Send". Action: Open list (§3b).
   - **Next 24 hours.** Number: meetings. Status: "2:00 pm Sample Labs, prep ready". Action: Open prep.
   - **Approve.** Number: accounts waiting. Status: "Each meets 7+ of 10". Action: Review 5.
5. **Agent asks** shows at most 5 one-tap question cards a day, for example "Is 'operations' the right team at Example Co.? Yes / No, finance". Each expires to a safe default, which is never "send".
6. **Review accounts** is the deck (§4).
7. **Deals that need attention** shows stalled deals only, at most 3, each with a stage track, a named reason and one action. Example: "Demo Inc. · Discovery · No dated next step for 12 days · Suggest next step". The full pipeline lives in Meetings → Pipeline filter.
8. **Last week** is a card shown from Friday to Monday (§6).
9. **Status strip** is a single muted line at the bottom: "2 research jobs running · 6 of 15 sends today · Next send 10:40".

**By role:**
- **Admin and Member** see the same order. Their approval actions are replaced (§7), and they also get a "Waiting for {Owner}" group under Needs you.
- **Viewers** land on View-only Today (§7).

## 2. Setup (once, guided; Settings is never needed to finish)
1. **Who approves sends?** "Me" or "Someone else (my founder or client)". Someone else: name and email, then a pending Owner seat and an invite. Nothing sends until they accept.
   - **Connect Claude** (D264, D267), after the data-use notice and before Your company: two link buttons with one or two word steps (claim the plan's monthly API credits; get a key), then one "Paste key" button that tests the key and moves on. A field with "Save and test" is the fallback; details sit under "Need help?". Can be skipped.
2. **Your company:** paste your website. The agent reads the whole site (up to 25 pages) and up to 15 public pages about the company and its founders: their own sites, articles and interviews, never LinkedIn (D268). It drafts the product, customer and value in plain words for you to confirm, and lists the founders it found (each with Remove) and every page it read, with links. When Claude itself can't run (no credit, a refused key, busy) the message says so.
3. **Where you are**, asked as traction and mapped to a stage:
   - "No customers yet" → pre-seed
   - "1–30 paying customers" → seed
   - "Repeatable sales, a team or a Series A" → Series A+

   A note explains: "This sets your starting playbook. Change it any time."
4. **Step 0**, by stage:
   - **Pre-seed:** a hypothesis template with an example ("We think {customer type} struggles with {problem} because {evidence}. We'll keep it if 2 of the first 80 accounts agree to a call; we'll rethink it if none do.").
   - **Seed:** mark your 3–5 best customers and 3 lost ones, by import (CSV or CRM) or by typing names. The agent shows the shared facts it found for you to confirm.
   - **Series A+:** import closed-won deals (at least 3). The agent shows the pattern.
5. **Time and pace:** minutes per day (10 / 20 / 30), sends per day (starts at 10 and grows to at most 30), weekly goal.
6. **Inbox:**
   - Google Workspace: "Connect with Google" through the hosted verified app.
   - Personal Gmail or anything else: "Copy and send yourself" (the default for non-technical founders). Testing mode is never shown.
   - Admin or Member: "Send {Owner} a one-click connect link", with status Waiting / Connected.
7. **Replies:**
   - Connected inbox: automatic.
   - Copy-and-send: a forwarding walkthrough with screenshots and a "Check now" button, or the "Replied" button for now.
   - Manual path, stated plainly: "Your unsubscribe link works instantly. If someone asks you to stop by replying, you'll tell us in the daily check, and new sends wait until you do."
8. **Sending health:** domain check in plain status ("Your email passes" / "Needs 1 fix"), registrar-specific steps, "Send these steps to whoever set up your website", and the recommendation to warm up a separate domain.
9. **Legal and booking:** sender name and postal address for the footer, and a booking link.

**Invited users** get a 3-step join instead: what your role can do, your own voice (optional), and minutes per day.

## 3. Replies
### 3a. Reply card (one per reply, never bulk)
- **Header:** the person, the company and the time received, for example "Jane Doe, Example Co. · 40 min ago".
- **Their message:** shown in full.
- **We think they mean:** one of interested, question, not now, wrong person, not interested, or opt-out.
- **Decision:** one line, for example "Suggest a call Thursday or Friday".
- **Draft:** the full drafted answer.
- **Actions:**
  - **Owner:** Approve reply / Edit / Don't reply.
  - **Admin and Member:** Send to {Owner}, plus "{Owner} notified · waiting 40 min".
- **Rules:**
  - Opt-outs never appear here: they are already handled, and the strip says "1 opt-out handled".
  - "Not interested" suppresses automatically and sends no closing note (D101); it shows in the strip as handled.

### 3b. LinkedIn to send
A list of rows, each with the person, the message, a "Copy and open LinkedIn" button and a "Sent" toggle. With assisted send turned on, the button becomes "Paste for me". You always press Send yourself (D83). Each row also shows the daily count against the limit.

## 4. Account card (the deck)
- **Top:**
  - company initials, name, and a description written as words ("Billing software with about 40 people")
  - the tier chip (Series A+ only)
  - the fit as "Meets 8 of 10" with an ⓘ
  - pre-seed also shows "Required 3 of 3"
- **Decision panel (light, calm, D96):**
  - The action headline, for example "Reach out this week".
  - People: one row per contact, showing initials, name and title, plus "starts day 4" for staggered contacts. Series A+ collapses this to "4 people across 2 teams", which expands.
  - Labelled numbers: Emails / LinkedIn (you send) / Over N days.
  - Actions, by role (§7).
  - In agency workspaces, a "Written in {Owner}'s voice" note.
- **Why we think they need you:**
  - the hypothesis sentence
  - rows for Why them, Why now and Why you (pre-seed: "What you'd build together", never proof)
  - for pre-seed, a "What argues against" row
  - each row has a real source link ("Source: job post, 11 days ago"), and proof chips show the permission level ("Case study, anonymized")
- **Footer:**
  - **All 10 criteria:** each criterion is Met ✓ (with source), Not met ✕ (with source) or Unknown ?. Required criteria are marked. Warm path counts only from founder-given data.
  - **Show sequence:** each step shows day, channel and subject, and expands to the full body with the To line and Edit in place. Regenerate sits at the end.
- **After Approve:**
  - A status line and toast: "Approved. First email Thursday 9:10 am their time to Jane Doe. Undo." (Undo lasts until the first send.)
  - The counter reads "2 of 5 · 1 approved".
- **Skip** opens one-tap reasons: wrong fit, bad timing, already talking, other. The reason feeds learning.
- **Later**, the peek ("Later · next is Sample Labs"), keeps this account in the queue for later.
- **End state:** "All 5 reviewed. 4 approved, 1 skipped. Next batch Monday."
- **Approve all** (Owner only) opens a summary:
  - the company names
  - people, emails, LinkedIn messages you send
  - first and last start dates under the daily limit
  - held back for a look: new segment, edited by someone else, a required criterion missing, or compliance unknown in a regulated workspace

  Focus moves to the summary heading and returns to the button when closed.

## 5. Accounts and Meetings (stage and role variants)
- **Accounts** has one tab per hypothesis or segment, plus a Lessons tab. Each row shows company, "Meets N of 10", stage track, owner and last activity. The default sort is fit, highest first. Members get a Mine / All toggle, defaulting to Mine.
  - **Pre-seed hypothesis tab:**
    - The header states the hypothesis and its keep/kill rule.
    - Once past the floor (2 batches, about 80 accounts), it asks: Keep / Reframe / Kill.
  - **Series A+:** a tier filter, plus a Buying group section on the account. That section lists roles found and missing, drawn only from non-LinkedIn sources.
- **Meetings** is a week calendar of company cards. Filters: Pipeline (full board, stalled first, named reasons), and Design partners (pre-seed).
  - **Kit order by stage:**
    - **Pre-seed:** "Say this", the questions, the commitment ask with ladder rungs, design-partner terms, red flags.
    - **Seed:** "Say this", insight, discovery questions (fewer with executives), matched proof, the 5 qualification fields.
    - **Series A+:** "Say this", exit criteria, buying-group map, security packet, mutual action plan.
  - **The outcome card** records the stage reached, the next step and its date. At pre-seed it also records the ladder rung.
- **Stall reasons** are always named, for example "No dated next step for 12 days" or "Close date moved twice". The thresholds come from the sales cycle set at setup.
- **Regulated workspaces:** an account whose compliance criterion is unknown is held back from bulk approve, with the label "Compliance not verified".

## 6. Last week (in app and weekly email, same content)
- **Did last week's change work?** One sentence, with the number behind it and a Keep / Undo choice.
- **Up to 3 lessons.** Each has its count and an "our estimate" label when it is judgment-based.
- **This week's plan.** It links to the Monday plan card. Accepting the plan never approves a send.
- **Roles:**
  - The Owner gets Keep / Undo.
  - Admins and Members get "Suggest to {Owner}".
  - Viewers can read it.
  - Every role receives the weekly email unless they turn it off.
- **Agencies:** one email per client, and a counts-only cross-client list (waiting approvals, replies, meetings per client) that never shows content across workspaces.

## 7. Role variants
- **Admin and Member** on any prepared account or reply:
  - **Primary button:** "Send to {Owner} →".
  - **Approve:** shown greyed with "Only {Owner} approves sends".
  - **After sending:** toast "Sent to Dana for approval. You'll see the answer here."
  - **Waiting for {Owner} group:** count, age of the oldest, and "Nudge" (at most one nudge a day).
  - **Returned items:** sit at the top, with the Owner's note.
- **Owner:** sees "Prepared by {name}" on those cards, with "See changes" (a diff). Items edited by someone else are held back from bulk approve.
- **Owner away** (F-S8-15a): Admins and Members see "Sending paused while Dana is away until Monday".
- **Viewer home (View-only Today):**
  - a "View only" banner
  - the glance (meetings next 24 h, replies count, accounts in sequence)
  - Deals that need attention, and Last week
  - account reasoning visible
  - draft and reply bodies hidden ("1 reply, content private")
  - meeting kits visible only if the Owner turns on "Can read meeting kits" for that Viewer
- **Workspace switcher** (agencies): at the top of the rail, the client name plus role badge, with a keyboard shortcut. Switching changes the page title and the voice note on cards.

## 8. Shared rules for build
- **Sample and demo data** never put the same company in two contradictory states.
- **The Tip of the day** names the person who actually replied. For Admins and Members it nudges the Owner ("Jane's reply waits on Dana").
- **Mobile, under 860 px:** a bottom tab bar (Today, Accounts, Meetings, Settings).
- **At ≤480 px:**
  - the header wraps
  - stats wrap
  - evidence rows and sequence rows stack, with the chip under the fact
  - tables stack into labelled rows
- **Accessibility:**
  - solid 2 px blue focus outline on every control
  - one `role="status"` line announces outcomes, and the card is not a live region
  - ⓘ toggles on click and is tied with `aria-describedby`
  - decorative arrows, initials and duplicate meters are `aria-hidden`
  - targets are at least 24×24
  - no transitions under reduced motion
  - a hidden `h1` names each page
  - remappable A / E / S keys on the deck, listed in Help
- **Status words** are fixed: Ready, Needs you, Waiting, Paused, Stopped, Stalled, Done.
