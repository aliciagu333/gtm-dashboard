# Permissions matrix (P4b step 3)
> Purpose: who can do what, per workspace — the pass/fail test for F-S8-01 · Load: warm · Updated: 2026-12-08 (v3: BP-32 rows made explicit, D655; v2 after FLOWS_AUDIT; agency model D81) · Format: role × action; ✓ allowed · own = items they created or own (F-S8-07a) · – not allowed (Viewer: control hidden; others: greyed with "Needs Owner — ask {name}", rule 35)
> Rules: D79 + D81 — **only the Owner approves sends, and the Owner is always the founder of the company that sends** (in agency client workspaces the client founder is Owner; the agency is Admin). Send approval can never be delegated. D80 (no delegate), rule 33 (highest permission wins), rule 36 (Viewer hides agent/approval controls).

> D99: rows updated after round 0; role behaviour on screen is in SCREENS_SPEC §7.

## Roles
- **Owner** — the founder of the sending company. One per workspace. Approves every send; owns the mailbox authorization; controls data rights. Cannot be removed or replaced by an Admin; hand-off needs the current Owner's action or a logged support recovery (F-S8-15b).
- **Admin** — runs setup, members and research. An agency is Admin in each client workspace. A GTM operator (C) is Admin by default. Never approves sends.
- **Member** — sales hire or teammate; researches, drafts, proposes. Never approves sends.
- **Viewer** — read-only stakeholder.
- **Sign-off guest** — external person with a Google account and one expiring Drive file shared with them only (F-S8-13, D660): approves or rejects ICP, account sample and message angles. No account, no send rights.

## Agency client workspaces (D81)
1. Created by the agency (Admin) and flagged "agency-managed".
2. Owner seat is **pending** until the invited client founder accepts; **no sending is possible while pending** and until sign-off (F-S8-13) is logged.
3. The client founder connects their own inbox (read + send through the mail adapter, D109) via a connect link the agency sends (approval follows the mailbox).
4. Client founder lands on a lightweight Owner home (SCR-36): approvals, replies, kits, weekly report; full app one click away.
5. The Owner may hand Owner-only **non-send** actions (Keep/Undo, proposals, Unverified acknowledgement) to an Admin per workspace. Send approval is never delegable.

| Area | Action | Owner | Admin | Member | Viewer |
|---|---|---|---|---|---|
| Sending | Approve an account's whole sequence once (emails + LinkedIn) and every reply individually (D84) | ✓ | – | – | – |
| Sending | Bulk approve gated accounts (7+ of 10, fresh trigger, required criteria met; held back: new segment, edited by others, compliance unknown in regulated) (D97/D98) | ✓ | – | – | – |
| Sending | Mark LinkedIn message sent (Send always pressed by the founder, D83) | ✓ | – | – | – |
| Sending | Turn on LinkedIn assisted send for own account (after risk notice) / run assisted paste | ✓ | – | – | – |
| Sending | Manual-send fallback / Mark sent / answer "Any replies?" | ✓ | – | – | – |
| Sending | Send a prepared account or reply to the Owner ("Send to {Owner}"), nudge once a day | – | ✓ | ✓ (own) | – |
| Sending | Propose suggested reply for approval | ✓ | ✓ | ✓ (own) | – |
| Sending | Undo an approval before the first send | ✓ | – | – | – |
| Sending | Pause sending (workspace / mailbox) | ✓ | ✓ | – | – |
| Sending | Resume after a health auto-pause (after checklist) | ✓ | – | – | – |
| Sending | Lower daily cap | ✓ | ✓ | – | – |
| Sending | Raise cap above the ramp schedule or above 30 | – | – | – | – |
| Sending | Authorize own mailbox (read + send through the mail adapter, D109) | ✓ | – | – | – |
| Sending | Send mailbox connect link to the mailbox holder | ✓ | ✓ | – | – |
| Sending | Set up reply forwarding / run capture test | ✓ | ✓ | – | – |
| Drafts | Create / edit / regenerate draft | ✓ | ✓ | ✓ (own) | – |
| Drafts | Reject with reason | ✓ | ✓ | ✓ (own) | – |
| Drafts | "Draft anyway" at evidence None (the account still cannot enter review without a sourced Why them and Why now; founder-input cards count) | ✓ | ✓ | ✓ | – |
| Drafts | Acknowledge "Unverified" fact | ✓ | delegable | – | – |
| Research | Run research / add accounts / bulk run (within cost cap) | ✓ | ✓ | ✓ | – |
| Research | Edit segments; Keep/Kill segment | ✓ | ✓ | – | – |
| Research | Flag evidence "wrong" | ✓ | ✓ | ✓ | – |
| Research | Snooze / follow account | ✓ | ✓ | ✓ | – |
| Research | Set a person's region (single or bulk) | ✓ | ✓ | ✓ | – |
| Research | Assign account owner | ✓ | ✓ | – | – |
| Replies | Read reply bodies | ✓ | ✓ | ✓ (own) | – (counts only) |
| Replies | Re-label reply intent | ✓ | ✓ | ✓ (own) | – |
| Replies | Mark "They replied on LinkedIn" / paste a reply | ✓ | ✓ | ✓ (own) | – |
| Meetings | Mark meeting booked | ✓ | ✓ | ✓ | – |
| Meetings | View meeting kit | ✓ | ✓ | ✓ | Agenda + outcome; full kit if the Owner turns on "Can read meeting kits" for that Viewer |
| Meetings | Confirm outcome / after-call | ✓ | ✓ | ✓ (own) | – |
| Meetings | Write a coaching note in a meeting kit (shared with the first sales hire only; D655) | ✓ | – | – | – |
| Pipeline | View board (Meetings → Pipeline filter; stalled deals on Today) | ✓ | ✓ | ✓ | ✓ (read-only) |
| Research | See account reasoning (hypothesis, Why rows, criteria) | ✓ | ✓ | ✓ | ✓ |
| Pipeline | Move stage | ✓ | ✓ | ✓ (own) | – |
| Pipeline | Reassign owner / hand-off | ✓ | ✓ | – | – |
| Lessons | View Last week / Lessons tab / weekly email | ✓ | ✓ | ✓ | ✓ |
| Lessons | Suggest a change to the Owner | – | ✓ | ✓ | – |
| Lessons | Keep / Undo learned rule | ✓ | delegable | – | – |
| Lessons | Approve improvement proposal | ✓ | delegable | – | – |
| AI view | See raw AI reasoning / recommendation buckets (bucket hiding is report-only; the Owner still sees and approves every reply) | ✓ | ✓ | ✓ | – |
| Review health | See own panel | ✓ | ✓ | ✓ | – |
| Review health | See team panel | ✓ | – | – | – |
| Settings | Workspace mode, regions, slip thresholds | ✓ | ✓ | – | – |
| Settings | Own time budget, own notifications | ✓ | ✓ | ✓ | ✓ (notifications) |
| Settings | Viewer redaction setting | ✓ | – | – | – |
| Settings | Legal identity, setup tracker | ✓ | ✓ | – | – |
| Settings | Voice profiles | ✓ | ✓ | Own; editor on founder's if named | – |
| Settings | Do-not-contact list edit | ✓ | ✓ | Add only | – |
| Settings | Remove a suppression entry | – (opt-outs never removed) | – | – | – |
| Settings | Members & roles (except Owner seat) | ✓ | ✓ | – | – |
| Settings | Give or remove the compliance-reviewer flag (D117; a flag on an Admin or Member, not a role) | ✓ | – | – | – |
| Drafts | Compliance review: "Claims OK" / "Needs change" (only with the compliance-reviewer flag; never approves sends) | – | flag | flag | – |
| Settings | Remove or replace the Owner | – (Owner hands off themself) | – | – | – |
| Settings | Hand off the Owner seat to a named Admin (takes effect only when they accept; D655) | ✓ | – | – | – |
| Settings | Set Owner away dates (sequences pause while away; D655) | ✓ | – | – | – |
| Settings | Delegate Keep/Undo, proposals or Unverified acknowledgement to an Admin (never send approval; D655) | ✓ | – | – | – |
| Settings | Let a Viewer read full meeting kits (D655) | ✓ | – | – | – |
| Settings | Own email sharing level: Private / Subject only / Shared (D655) | ✓ | ✓ | ✓ | – |
| Settings | Cost cap | ✓ | ✓ | – | – |
| Data | Export workspace | ✓ | – | – | – |
| Data | Export audit log | ✓ | ✓ | – | – |
| Data | Log a data-subject request / per-person export or delete / delete workspace | ✓ | Log request only | – | – |
| Agency | Create client workspace (flagged agency-managed) | ✓ | ✓ (agency) | – | – |
| Agency | Create / regenerate / revoke sign-off link | ✓ | ✓ | – | – |
| Agency | Hide reply categories from the Owner home report | ✓ | ✓ | – | – |
| Agency | Switch workspace | ✓ | ✓ | ✓ | ✓ |

Sign-off guest (external link, no account): view ICP, account sample and message angles; approve or reject each with notes. Nothing else.

## Test rule (F-S8-01)
Each cell is one API test: allowed cells succeed; "–" cells return 403 and the UI hides (Viewer) or greys and explains the control (others). "Own" cells succeed only on items the user created or owns (F-S8-07a). "Delegable" = allowed only after the Owner grants it for that workspace; logged. Invariant tests: (1) no role but Owner can approve a send; (2) no send while the Owner seat is pending or sign-off is missing in an agency-managed workspace; (3) the mailbox used for a send was authorized by that workspace's Owner. The matrix and tests change together.
