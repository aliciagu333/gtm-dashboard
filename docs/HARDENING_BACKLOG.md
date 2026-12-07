# Hardening backlog
> Purpose: rare or extreme cases moved out of the lean build prompts (D200, D382); prioritised after beta from real bugs · Load: cold · Nothing here was deleted from the plan, it was deferred.

Each section is owned by the thread that rewrote that batch of prompts. Add a line per item: the case, where it came from, and the Tier (1 = promote with tests the moment it touches sending, data or money).

## BP-06 to BP-09 (batch lean/bp-06-09)

### BP-06 account page, people, evidence, email verification
- People who changed jobs since the source was written (AI-43 beyond the same-name and ex-employee fixtures). Tier 2.
- Shared inboxes (info@, sales@) beyond the "role address flagged" rule; companies with no team page; sources that disappear between re-checks (beyond "Source no longer available"). Tier 2.
- Proof items with "anonymized" permission in every Why-you phrasing variant. Tier 2.
- Tests-ahead Tier 2 hardening dropped from the first pass: bug tests AI-39, AI-41, AI-42, UI-32, WEB-33, WEB-34 and per-control e2e cases (the behaviour is still required; a reviewer checks it).

### BP-07 voice, writer, reviewer
- Thin or conflicting evidence cards across one account; a founder with an unusual voice; accented names and very long company names in subject and body; a stage switch mid-draft. Tier 2.
- Voice judge κ per test voice beyond plumbing on cassettes (live eval on Alicia's key stays a needs-alicia item, needed before BP-20). Tier 2.
- Reviewer rubber-stamp cases beyond E3 on cassettes (AI-50), IME composition, paste cleaning, form reset (UI-17, UI-40, UI-63), locale pages (WEB-22). Tier 2.

### BP-08 review queue
- Empty deck, one item, 30 items at 320 px, a card that disappears while open, slow network, two tabs with remapped keys. Tier 2 (the two-tab "Already reviewed" and key-repeat cases stay Tier 1 in the prompt).
- Invalid nesting and focus obscured by sticky bars (UI-34, UI-71); extra per-screen timing beyond the 200 ms card render. Tier 2 (UI-92 itself stays Tier 1 via BP-02).

### BP-09 owner approval
- Network failure mid-batch beyond the all-or-nothing-per-account test; an account that loses its trigger while the summary is open; an edit in another tab during approval beyond the GC-A2 test. These touch approvals, so they are Tier 1 the moment a real bug shows: promote with tests.
- Toast announcement timing for assistive tech (UI-44) and the stage-switch question UI states. Tier 2.
