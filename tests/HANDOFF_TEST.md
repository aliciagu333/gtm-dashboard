# Handoff test
> Run at the start of every new chat. Pass/fail.
1. Run `python3 scripts/validate_context.py` → PASS, and note the R range, message count, ask count.
2. Restate every R# in one line. PASS only if the count matches step 1 and no meaning changed.
3. State phase, now, next exactly as in STATUS.md.
4. Name the escalation cases (authority, pure preference) and the 8-step lifecycle.
Any FAIL → re-read files, redo, and add 1 to "Redirects" in STATUS.md.
