#!/usr/bin/env python3
"""Print the bug-register rows a build prompt must handle (docs/spec/BUG_PREVENTION.md).
Two-tier testing (D197, docs/TESTING_TIERS.md): each row's `Lane` column is `tier1` (needs a
test) or `tier2` (a reviewer checklist item, no test). Rows are printed under those two headings.
Usage:
  python3 scripts/bugs_for.py BP-NN           home rows, re-test rows ("Also"), and standing rows
  python3 scripts/bugs_for.py BP-NN --check   also fail if a home or re-test TIER 1 row has no
                                              test file (tests/bugs/<ID>.* or supabase/tests/<ID>.sql)"""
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
hdr = "| ID | Home | Also | Standing | Bug | Failure in this product | Prevention | Proof test | Tier | Conf | Lane |\n|---|---|---|---|---|---|---|---|---|---|---|"
# The Lane is always the LAST cell (a few rows carry pipes inside code, so counting cells from the
# left is unreliable, e.g. DB-40). Only an exact `tier2` makes a row Tier 2; anything else is Tier 1
# (fail safe), and an invalid Lane value fails this script so a typo can never drop a test.
def lane(l):
    last = cells(l)[-1]
    return last if last in ("tier1", "tier2") else None
bad_lanes = [cells(l)[0] for l in rows if lane(l) is None]
if bad_lanes:
    sys.exit(f"Rows with no valid Lane (tier1 or tier2) in docs/spec/BUG_PREVENTION.md: {', '.join(bad_lanes)}")
def tier1(rows): return [l for l in rows if lane(l) != "tier2"]
def tier2(rows): return [l for l in rows if lane(l) == "tier2"]
print(f"# {bp}: {len(home)} home rows, {len(again)} re-test rows, {len(standing)} standing rows from other prompts (CI runs their tests on every change)")
print("# Two-tier testing (D197, docs/TESTING_TIERS.md): tier1 rows need a test in tests/bugs/<ID>.*; tier2 rows are a reviewer checklist item (build the prevention, no test).\n")
for title, part in (("Home (build it here)", home), ("Also (re-test here)", again), ("Standing (keep passing)", standing)):
    print(f"## {title}")
    for lane_title, lane_rows in (("Tier 1 — needs a test, before the code", tier1(part)), ("Tier 2 — reviewer checklist, no test", tier2(part))):
        print(f"### {lane_title} ({len(lane_rows)})\n{hdr}")
        print("\n".join(lane_rows)); print()
if check:
    needed = tier1(home + again)
    missing = []
    for l in needed:
        i = cells(l)[0]
        if not (list((root / "tests" / "bugs").glob(f"{i}.*")) or (root / "supabase" / "tests" / f"{i}.sql").exists()):
            missing.append(i)
    if missing:
        sys.exit(f"Missing Tier 1 bug tests for {bp}: {', '.join(missing)}")
    print(f"All {len(needed)} Tier 1 bug tests for {bp} exist ({len(tier2(home + again))} Tier 2 rows are reviewer checklist items).")
