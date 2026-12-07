# BP-29: Extras: saved views and bulk triage, self-host, notification toggles, retention purge
Serves: R9, R10, R25, R36 | Decisions: D101, D110, D112, D118 | Depends on: BP-28 (merged) | Recommended effort: high (the retention purge and bulk guard are Tier 1)
Status: approved, lean rewrite (D200)

<objective>
Founders triage fast without ever bulk-sending, and anyone can run their own copy for free with every safety rule on by default.
</objective>

## Tier 1 rules this touches (verbatim)
- Bulk actions never approve or send, and the bulk action list is a fixed allow-list (skip, later, research again); the action layer refuses any other name (D620).
- The self-host default config has every guardrail on and needs no paid service; the retention purge never touches suppression records.
- Safety alerts (opt-out, send failure, bounce spike, sending paused by a safety check) are always real-time and cannot be turned off.
- One founder per workspace (D118).

## Must work
1. Saved views (migration `saved_views` with constraints and an upgrade fixture), filters and bulk triage for research and drafts. Bulk calls the same single-item handlers as BP-05b, BP-08 and BP-25 so state-machine guards apply; refused rows are listed with the reason; skip takes one of BP-08's four reasons; research again shows BP-03d's estimate first and is refused over the cap; max 500 rows, 100 per transaction, one audit row per batch, resumable.
2. Self-host: docs/SELF_HOST.md extends BP-09b's runbook (fork, own free Cloudflare Pages, own Google sign-in client in Testing mode, own AI key), README "Compliance responsibilities"; guardrails on by default and no env var or config key can turn one off (a planted `DISABLE_*` flag fails the build); a fresh-clone CI job runs the guide's fenced `selfhost` blocks with fakes, builds, serves `out/` and passes the smoke suite. No card or secret needed.
3. Notification per-type toggles and "pause real-time, keep digest" as keys on BP-23's `notif_prefs` (no new table). The action layer refuses a write that turns a safety alert off or turns everything off; the pause moves only non-safety items to the digest and ends by itself.
4. 12-month purge at app open (leader tab) after overdue sends are re-evaluated: unengaged people (no human reply, meeting or open deal in 12 months) first collected over 12 months ago; the first-collected clock never resets; queued steps are cancelled first (reason "data retention"), then BP-23's `erase_person()` and `erasure_log` remove them, 200 per transaction, resumable, idempotent. Person-linked claims and snapshots go with the person (company-level facts stay). Suppression, hard-bounce hashes and the pseudonymised audit log are kept; older Drive backups holding them are deleted and an older restore replays the erasure log. "Your data" shows the last purge and count.


## Tier 1 controls (each needs a contract row + e2e asserting screen and database; all other controls are Tier 2)
- BULK.triage (approve and send never offered), NOTIF.toggle (safety alerts cannot be turned off). VIEW.save is Tier 2.

<acceptance_tests>
- Given bulk actions Then approve and send are never offered, and the action layer refuses them if called (F-S8-08). [Tier 1]
- Given a saved view When reopened Then the same filters apply.
- Given a fresh clone in CI Then it builds and passes the smoke suite from the docs only, guardrails on, no paid service (F-S9-01, R37).
- Given notification toggles Then defaults match and safety alerts can't all be turned off (F-S9-04). [Tier 1]
- Given unengaged people first collected over 12 months ago When the app opens Then the purge removes them while suppression and audit rows remain, a scheduled step for a purged person is cancelled with the reason shown, and a person with a reply, meeting or open deal in 12 months is kept without their clock reset (F-S9-08, GC-G4). [Tier 1]
- Given a backup made before a purge When restored Then purged people are removed again by the erasure log replay (D623). [Tier 1]
- Given 500 selected rows When bulk skip, later or research again runs Then refused rows are untouched and listed, the estimate shows before research again, and no approve, send or mark-sent name is accepted by the bulk endpoint (D620). [Tier 1]
</acceptance_tests>

## Out of scope
Shared workspaces and team extras (BP-32/33); company sign-in and data location (BP-31). Rare cases (saved view naming a removed filter, laptop closed for a month, self-hoster without a custom domain) are in docs/HARDENING_BACKLOG.md.

<bug_guards>
Run `python3 scripts/bugs_for.py BP-29` (prints only this prompt's rows). Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item.
</bug_guards>

<checks>
- While building: `pnpm verify:fast`. Once before the PR: `pnpm verify:full`. CI runs the 3-browser e2e; do not also run it locally.
- `python3 scripts/bugs_for.py BP-29`: Tier 1 rows need a passing test; Tier 2 rows are a reviewer checklist item. Never load DECISIONS.md or BUG_PREVENTION.md whole.
- Tier 1 parts: tests are committed before the code and the commit hash goes in the build-log (cloud cannot push tags). Tier 2 parts: tests with the code, no tag, no per-control e2e; extend the founder-journey e2e if a journey step is added.
- Use only this prompt's D# block (D620-D629). Log to docs/build-log/BP-29.md.
</checks>

<on_failure>
Reviewer agent (fresh context) checks against this prompt; then build-log entry, PR, merge when all 4 checks are green. If something fails: Resolution Loop (docs/STANDARDS.md §6), record the conclusion as a D#, and keep going. Never weaken a Tier 1 rule.
</on_failure>
