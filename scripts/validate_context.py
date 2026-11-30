#!/usr/bin/env python3
"""Deterministic check that the project memory follows docs/STANDARDS.md. Run: python3 scripts/validate_context.py"""
import re, sys, json, pathlib, glob
root = pathlib.Path(__file__).resolve().parent.parent
docs, fails = root / "docs", []
def read(p): return p.read_text() if p.exists() else ""

# §1 required files + headers + hot budget
HOT = ["INDEX.md", "PROTOCOL.md", "REQUIREMENTS.md", "STATUS.md"]
WARM = ["STANDARDS.md", "DECISIONS.md", "ASK_LEDGER.md", "ROADMAP.md", "RESEARCH_PLAN.md", "PRODUCT_SCOPE.md", "HANDOFF.md"]
for f in HOT + WARM:
    t = read(docs / f)
    if not t: fails.append(f"missing docs/{f}"); continue
    l = t.splitlines()
    if not (l[0].startswith("# ") and len(l) > 1 and l[1].startswith("> Purpose:") and "Load:" in l[1] and re.search(r"Updated: \d{4}-\d{2}-\d{2}", l[1])):
        fails.append(f"docs/{f}: header must be '# Title' + '> Purpose: … · Load: … · Updated: YYYY-MM-DD …' (STANDARDS §1)")
for f in glob.glob(str(docs / "playbooks" / "*.md")) + glob.glob(str(docs / "BUILD_LOG.md")):
    l = pathlib.Path(f).read_text().splitlines()
    if len(l) < 2 or not l[1].startswith("> Purpose:"): fails.append(f"{f}: missing standard header")
hot_words = sum(len(read(docs / f).split()) for f in HOT)
if hot_words > 2000: fails.append(f"hot files are {hot_words} words (limit 2,000, D33)")

# §2/§3 IDs and records
def ids(pattern, text): return [int(x) for x in re.findall(pattern, text, re.M)]
def consecutive(name, nums):
    if len(nums) != len(set(nums)): fails.append(f"{name}: duplicate IDs")
    elif nums and sorted(nums) != list(range(1, max(nums) + 1)): fails.append(f"{name}: IDs not consecutive")
msgs = ids(r"^## M(\d+) —", read(root / "private" / "USER_MESSAGES_VERBATIM.md")); consecutive("messages", msgs)
reqs = ids(r"^\| R(\d+) \|", read(docs / "REQUIREMENTS.md")); consecutive("requirements", reqs)
decs = ids(r"^\| D(\d+) \|", read(docs / "DECISIONS.md")); consecutive("decisions", decs)
for row in re.findall(r"^\| D\d+ \|.*$", read(docs / "DECISIONS.md"), re.M):
    cells = [c.strip() for c in row.strip("|").split("|")]
    if len(cells) != 9: fails.append(f"decision row has {len(cells)} fields (need 9): {cells[0]}")
    elif not (cells[2] == "active" or cells[2].startswith("superseded by D")): fails.append(f"{cells[0]}: bad status '{cells[2]}'")
    elif cells[3] not in ("decision", "resolution"): fails.append(f"{cells[0]}: bad type '{cells[3]}'")
for row in re.findall(r"^\| R\d+ \|.*$", read(docs / "REQUIREMENTS.md"), re.M):
    cells = [c.strip() for c in row.strip("|").split("|")]
    if len(cells) != 4 or not (cells[3] == "active" or cells[3].startswith("superseded by R")): fails.append(f"requirement row malformed: {cells[0]}")
asks = re.findall(r"^\| M(\d+)\.(\d+) \|.*$", read(docs / "ASK_LEDGER.md"), re.M)
ask_msgs = {int(m) for m, _ in asks}
missing = [m for m in msgs if m not in ask_msgs and m != max(msgs, default=0)]  # newest message may be mid-processing
if missing: fails.append(f"messages with no asks in ASK_LEDGER: {missing}")
for row in re.findall(r"^\| M\d+\.\d+ \|.*$", read(docs / "ASK_LEDGER.md"), re.M):
    cells = [c.strip() for c in row.strip("|").split("|")]
    if len(cells) != 7 or cells[5] not in ("done", "in-progress", "pending", "ongoing"): fails.append(f"ask row malformed or bad status: {cells[0]}")

# privacy (D34)
gi = read(root / ".gitignore")
for need in ["private/", ".env"]:
    if need not in gi: fails.append(f".gitignore must contain {need}")

# prompts (§9)
for p in sorted(glob.glob(str(root / "prompts" / "BP-*.md"))):
    t = pathlib.Path(p).read_text()
    for need in ["Serves:", "Recommended effort:", "<objective>", "<acceptance_tests>", "<checks>", "<on_failure>"]:
        if need not in t: fails.append(f"{pathlib.Path(p).name}: missing {need}")

# Claude Code rails + skills (skill guide)
for f in ["CLAUDE.md", "tests/HANDOFF_TEST.md", "tests/SKILL_TRIGGER_TESTS.md", ".claude/agents/reviewer.md", "scripts/log_message.py"]:
    if not (root / f).exists(): fails.append(f"missing {f}")
try: json.loads(read(root / ".claude" / "settings.json"))
except Exception as e: fails.append(f".claude/settings.json invalid: {e}")
if len(read(root / "CLAUDE.md").splitlines()) > 200: fails.append("CLAUDE.md over 200 lines")
for sk in glob.glob(str(root / ".claude" / "skills" / "*" / "SKILL.md")):
    t = pathlib.Path(sk).read_text(); folder = pathlib.Path(sk).parent.name
    fm = re.match(r"^---\n(.*?)\n---\n", t, re.S)
    if not fm: fails.append(f"{folder}: frontmatter missing"); continue
    nm = re.search(r"^name:\s*(\S+)", fm.group(1), re.M); ds = re.search(r"^description:\s*(.+)", fm.group(1), re.M)
    if not nm or nm.group(1) != folder or not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", folder): fails.append(f"{folder}: name must be kebab-case and match folder")
    if not ds or len(ds.group(1)) > 1024 or "<" in fm.group(1) or ">" in fm.group(1): fails.append(f"{folder}: bad description")
    if (pathlib.Path(sk).parent / "README.md").exists(): fails.append(f"{folder}: no README.md inside skills")
    if len(t.split()) > 5000: fails.append(f"{folder}: SKILL.md over 5,000 words")

# stale references to retired files
for f in list(docs.glob("*.md")) + [root / "CLAUDE.md"] + list((root / ".claude").rglob("*.md")) + list((root / "prompts").glob("*.md")) + list((root / "tests").glob("*.md")):
    t = f.read_text()
    for old in ["INTERACTION_PROTOCOL", "ACTION_STANDARD", "RESOLUTION_LOG", "docs/PLAN.md", "docs/USER_MESSAGES_VERBATIM"]:
        if old in t: fails.append(f"{f.relative_to(root)}: stale reference to {old}")

print(f"messages {len(msgs)} · requirements R1-R{max(reqs, default=0)} · decisions {len(decs)} · asks {len(asks)} · hot words {hot_words}/2000")
if fails:
    for f in fails: print("FAIL:", f)
    sys.exit(1)
print("PASS: memory follows STANDARDS.md")
