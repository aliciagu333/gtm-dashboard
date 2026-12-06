# Status
> Purpose: where the project is right now · Load: hot · Updated: 2026-12-05 · Format: STANDARDS.md §1

Phase: P6 build, browser-first $0 website (R37, D118). Product, not hackathon (R33)
Now: BP-02 app shell + design-system built on `bp-02` — full ladder green (checks 17, unit 58, acceptance 70, e2e 32, control-inventory 3, bugs 208, mutation 120, performance 2); the control-inventory + performance rungs activated and pass (0 untested controls, first-load <200 KB). Design system hand-built against tokens.css with zero new runtime deps (D148). Reviewer substantive-PASS. PR #4's 3-engine CI then surfaced 2 Firefox e2e failures (local verify:full is Chromium-only, D131); fixed at the real cause as **D149** — PWA "opens offline" test rewritten to the real cache-served load path + offline-reload render (stronger), ⓘ hit-area rounds Firefox's sub-pixel boundingBox, and a real macOS-WebKit Safari bug (buttons don't focus on click → ⓘ Esc-close dead, UI-47) fixed in Info.tsx. `CI=1 playwright test` 96/96 across chromium+firefox+webkit; verify:full green; reviewer (fresh) PASS. Pushing D149 to bp-02 → PR #4 CI → merge.
Next: BP-03a (per BUILD_PLAN order).
Blockers: none.
Human tasks (Alicia): none pending (sign-in step-2 confirmed).
Redirects this phase: 0
Open asks: see ASK_LEDGER.md (status pending/in-progress)
