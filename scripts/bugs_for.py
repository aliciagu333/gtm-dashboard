#!/usr/bin/env python3
"""Print the bug-register rows a build prompt must turn into tests (docs/spec/BUG_PREVENTION.md).
Usage:
  python3 scripts/bugs_for.py BP-NN           home rows, re-test rows ("Also"), and standing rows
  python3 scripts/bugs_for.py BP-NN --check   also fail if a home or re-test row has no test file
                                              (tests/bugs/<ID>.* or supabase/tests/<ID>.sql)"""
import re, sys, pathlib
args = [a for a in sys.argv[1:] if not a.startswith("--")]
if not args:
    sys.exit(__doc__)
bp, check = args[0], "--check" in sys.argv
root = pathlib.Path(__file__).resolve().parent.parent
reg = (root / "docs" / "spec" / "BUG_PREVENTION.md").read_text()
plan = (root / "docs" / "BUILD_PLAN.md").read_text()
if not re.search(rf"^\| {re.escape(bp)} \|", plan, re.M):
    sys.exit(f"{bp} is not a prompt in docs/BUILD_PLAN.md")
rows = [l for l in reg.splitlines() if re.match(r"\| (UI|DB|EM|JOB|AI|WEB|CC|SEC)-\d+ \|", l)]
def cells(l): return [c.strip() for c in l.strip().strip("|").replace("\\|", "\x00").split("|")]
def also(l): return set(t for t in re.split(r"[,\s]+", cells(l)[2]) if t)
home = [l for l in rows if cells(l)[1] == bp]
again = [l for l in rows if cells(l)[1] != bp and bp in also(l)]
standing = [l for l in rows if cells(l)[3] == "yes" and l not in home]
hdr = "| ID | Home | Also | Standing | Bug | Failure in this product | Prevention | Proof test | Tier | Conf |\n|---|---|---|---|---|---|---|---|---|---|"
print(f"# {bp}: {len(home)} home rows, {len(again)} re-test rows, {len(standing)} standing rows from other prompts (CI runs their tests on every change)\n")
for title, part in (("Home (build + test before code)", home), ("Also (re-test here)", again), ("Standing (keep passing)", standing)):
    print(f"## {title}\n{hdr}"); print("\n".join(part)); print()
if check:
    missing = []
    for l in home + again:
        i = cells(l)[0]
        if not (list((root / "tests" / "bugs").glob(f"{i}.*")) or (root / "supabase" / "tests" / f"{i}.sql").exists()):
            missing.append(i)
    if missing:
        sys.exit(f"Missing bug tests for {bp}: {', '.join(missing)}")
    print(f"All {len(home) + len(again)} bug tests for {bp} exist.")
