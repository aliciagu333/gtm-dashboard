#!/usr/bin/env python3
"""PreToolUse hook (rails BR-1 and BR-5, D107/D108). Fails closed.
Blocks: (1) edits to committed locked tests; (2) edits to the rails themselves (always: bugs_for.py, BUG_PREVENTION.md,
.verify/, .git/; after the `rails-locked` git tag: .github/, tooling/, test-runner configs); (3) Bash commands that name a
protected path together with a command that can write. New test files may still be created. Hooks stop the common
routes; CI and GitHub protections are the real lock (docs/spec/BUG_PREVENTION.md §3)."""
import json, os, re, subprocess, sys

def deny(msg):
    print(f"BLOCKED (rail BR-1/BR-5): {msg} If a locked file is truly wrong, stop, record a D# with evidence and ask Alicia.", file=sys.stderr)
    sys.exit(2)

try:
    data = json.load(sys.stdin)
    root = os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())
    tool = data.get("tool_name", "")
    ti = data.get("tool_input") or {}

    def git(*a):
        return subprocess.run(["git", "-C", root, *a], capture_output=True, text=True, timeout=20)
    rails_locked = bool(git("tag", "-l", "rails-locked").stdout.strip())

    TEST_DIRS = ("tests/acceptance/", "tests/bugs/", "tests/e2e/", "tests/contracts/", "tests/db/", "supabase/tests/", "tooling/rail-fixtures/")
    ALWAYS = ("scripts/bugs_for.py", "docs/spec/bug_prevention.md", ".verify/", ".git/")
    AFTER_RAILS = (".github/", "tooling/", "vitest.config", "playwright.config", "stryker.conf", "eslint.config", ".eslintrc", "stylelint.config")

    def committed(rel):
        return bool(git("log", "--all", "-1", "--format=%H", "--", rel).stdout.strip())

    def check_path(p):
        if not p:
            return
        full = os.path.realpath(p if os.path.isabs(p) else os.path.join(root, p))
        rel = os.path.relpath(full, root).replace(os.sep, "/")
        low = rel.casefold()
        if low.startswith(".."):
            return
        if any(low.startswith(a) or low == a for a in ALWAYS):
            deny(f"{rel} is part of the rails and cannot be edited by the builder.")
        if rails_locked and any(low.startswith(a) for a in AFTER_RAILS):
            deny(f"{rel} is a locked rail (tag rails-locked exists).")
        if any(low.startswith(d) for d in TEST_DIRS):
            # match committed history case-insensitively (macOS disks ignore case)
            hist = git("log", "--all", "--name-only", "--format=").stdout.casefold().split()
            if low in hist:
                deny(f"{rel} is a committed locked test. Do not edit it to make code pass.")

    if tool == "Bash":
        low = (ti.get("command") or "").casefold().strip()
        # read-only helpers the builder and reviewer must be able to run
        if re.fullmatch(r"python3 (scripts/bugs_for\.py|scripts/validate_context\.py|\.claude/hooks/fingerprint\.py)( [a-z0-9_.\- ]*)?", low):
            sys.exit(0)
        if re.search(r"\bgit\s+tag\s+.*(-d\b|--delete|-f\b|--force)", low) or re.search(r"\bgit\s+push\b.*(--delete|--force|-f\b|\s:|--mirror|--prune)", low) \
                or re.search(r"\bgit\s+(filter-branch|filter-repo|replace|update-ref)\b", low):
            deny("deleting, moving or force-pushing tags and history is not allowed during a build.")
        protected = list(TEST_DIRS) + ["bugs_for.py", "bug_prevention.md", ".verify", ".claude/"]
        if rails_locked:
            protected += list(AFTER_RAILS)
        writes = re.search(r"(sed\s+-[a-z]*i|perl\s+-[a-z]*i|>|\btee\b|\bmv\b|\bcp\b|\brm\b|\bln\b|\btruncate\b|\bchmod\b|\bdd\b|\binstall\b|"
                           r"\bgit\s+(rm|mv|checkout|restore|update-index|reset|stash|apply|commit\s+--amend|rebase)|"
                           r"\bpython3?\b|\bnode\b|\bperl\b|\bruby\b|\bdeno\b|\bbun\b|\bnpx\b)", low)
        if writes and any(p in low for p in protected):
            deny("this command names a protected path together with a command that can write, move or delete files.")
    else:
        for key in ("file_path", "notebook_path", "path"):
            check_path(ti.get(key))
        for e in ti.get("edits") or []:
            if isinstance(e, dict):
                check_path(e.get("file_path"))
    sys.exit(0)
except SystemExit:
    raise
except Exception as e:  # fail closed
    deny(f"lock hook error ({type(e).__name__}); refusing the edit.")
