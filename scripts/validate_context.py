#!/usr/bin/env python3
"""Deterministic check that the project memory follows docs/STANDARDS.md. Run: python3 scripts/validate_context.py"""
import re, sys, json, pathlib, glob
root = pathlib.Path(__file__).resolve().parent.parent
docs, fails = root / "docs", []
def read(p): return p.read_text() if p.exists() else ""

# §1 required files + headers + hot budget
HOT = ["INDEX.md", "PROTOCOL.md", "REQUIREMENTS.md", "STATUS.md"]
WARM = ["STANDARDS.md", "DECISIONS.md", "ASK_LEDGER.md", "ROADMAP.md", "RESEARCH_PLAN.md", "PRODUCT_SCOPE.md", "HANDOFF.md", "BUILD_PLAN.md"]
for f in HOT + WARM:
    t = read(docs / f)
    if not t: fails.append(f"missing docs/{f}"); continue
    l = t.splitlines()
    if not (l[0].startswith("# ") and len(l) > 1 and l[1].startswith("> Purpose:") and "Load:" in l[1] and re.search(r"Updated: \d{4}-\d{2}-\d{2}", l[1])):
        fails.append(f"docs/{f}: header must be '# Title' + '> Purpose: … · Load: … · Updated: YYYY-MM-DD …' (STANDARDS §1)")
for f in glob.glob(str(docs / "playbooks" / "*.md")) + glob.glob(str(docs / "BUILD_LOG.md")) + glob.glob(str(docs / "build-log" / "BP-*.md")):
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
decs = ids(r"^\| D(\d+) \|", read(docs / "DECISIONS.md"))
# D177: each build prompt owns a block of D# numbers (docs/build_queue.json "d_block"), so
# parallel builders never clash. Unused numbers inside a block are allowed gaps; nothing else is.
def reserved_numbers():
    try: q = json.loads(read(docs / "build_queue.json"))
    except Exception: return set()
    out = set()
    for row in q.get("prompts", []):
        m = re.fullmatch(r"D(\d+)-D(\d+)", str(row.get("d_block", "")))
        if m: out.update(range(int(m.group(1)), int(m.group(2)) + 1))
    return out
_res = reserved_numbers()
if len(decs) != len(set(decs)): fails.append("decisions: duplicate IDs")
elif decs and sorted(set(range(1, max(decs) + 1)) - set(decs) - _res): fails.append(f"decisions: IDs not consecutive (missing {sorted(set(range(1, max(decs) + 1)) - set(decs) - _res)[:5]})")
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

# R34 ID coverage (P4c, M62): every FEATURES and GUARDRAILS_CODE ID is in docs/BUILD_PLAN.md, in the right wave
cov = ""
feat_txt, gc_txt, plan_txt = read(docs / "design" / "FEATURES.md"), read(docs / "spec" / "GUARDRAILS_CODE.md"), read(docs / "BUILD_PLAN.md")
if feat_txt and gc_txt and plan_txt:
    prio = {}
    for line in feat_txt.splitlines():
        m = re.match(r"\|\s*(F-[A-Z0-9]+-\d+[a-z]?)\s*\|", line)
        if not m: continue
        c = [x.strip() for x in line.split("|")]
        p = c[3] if m.group(1).startswith("F-X") else c[4]
        prio[m.group(1)] = "split" if p.startswith("Must") and "Should" in p else "Must" if p.startswith("Must") else "Should" if p.startswith("Should") else "Later" if p.startswith("Later") else "?" + p
    gcs = set(re.findall(r"^\| (GC-[A-J]\d+) \|", gc_txt, re.M))
    want_wave = {"Must": {"P6a", "P6d"}, "Should": {"P6b", "P6d"}, "Later": {"P6c", "P6d"}}  # R36/D110; P6d = shared workspaces after core (D118)
    seen, gc_seen, bp_ids = {}, {}, {}
    for line in plan_txt.split("## Prompt map")[-1].splitlines():
        m = re.match(r"\| (BP-\d+[a-z]?) \|", line)
        if not m: continue
        c = [x.strip() for x in line.strip("|").split("|")]
        if len(c) != 7: fails.append(f"BUILD_PLAN {m.group(1)}: row needs 7 cells"); continue
        bp, wave = c[0], c[2]
        bp_ids[bp] = []
        for fid, part in re.findall(r"(F-[A-Z0-9]+-\d+[a-z]?)(?:\s*\((Must|Should)[^)]*\))?", c[5]):
            seen.setdefault(fid, []).append((wave, part or "", bp)); bp_ids[bp].append(fid)
        for g in re.findall(r"GC-[A-J]\d+", c[6]):
            gc_seen.setdefault(g, []).append(bp); bp_ids[bp].append(g)
    for fid, pr in prio.items():
        got = seen.get(fid, [])
        if pr.startswith("?"): fails.append(f"FEATURES {fid}: unknown priority '{pr[1:]}'")
        elif not got: fails.append(f"coverage: {fid} ({pr}) is in no build prompt")
        elif pr == "split":
            if not any(w == "P6a" and pt == "Must" for w, pt, _ in got) or not any(w == "P6b" and pt == "Should" for w, pt, _ in got):
                fails.append(f"coverage: split row {fid} needs a '(Must)' part in P6a and a '(Should: …)' part in P6b")
        elif len(got) > 1: fails.append(f"coverage: {fid} mapped more than once")
        elif got[0][0] not in want_wave[pr]: fails.append(f"coverage: {fid} is {pr} but planned in {got[0][0]}")
    for fid in set(seen) - set(prio): fails.append(f"coverage: BUILD_PLAN lists {fid}, not in FEATURES.md")
    for g in sorted(gcs):
        if len(gc_seen.get(g, [])) != 1: fails.append(f"coverage: {g} needs exactly one home prompt (has {len(gc_seen.get(g, []))})")
    for g in set(gc_seen) - gcs: fails.append(f"coverage: BUILD_PLAN lists {g}, not in GUARDRAILS_CODE.md")
    backlog = read(docs / "ROADMAP.md").split("## Post-beta backlog")[-1].split("## Critical path")[0]
    for fid in set(re.findall(r"F-[A-Z0-9]+-\d+[a-z]?", backlog)):
        if prio.get(fid) not in ("Should", "Later", "split"): fails.append(f"ROADMAP backlog: {fid} is not a Should/Later/split row in FEATURES ({prio.get(fid)})")
    written = 0
    for bp, idl in bp_ids.items():
        files = glob.glob(str(root / "prompts" / f"{bp}-*.md"))
        if not files: continue
        written += 1; t = pathlib.Path(files[0]).read_text()
        for i in idl:
            if i not in t: fails.append(f"{pathlib.Path(files[0]).name}: planned ID {i} missing from the prompt")
    # bug register (D107): unique IDs, valid home prompt, written prompts load their rows
    reg = read(docs / "spec" / "BUG_PREVENTION.md")
    bug_rows = re.findall(r"^\| ((?:UI|DB|EM|JOB|AI|WEB|CC|SEC)-\d+) \| (BP-\d+[a-z]?) \|", reg, re.M)
    if not bug_rows: fails.append("BUG_PREVENTION.md: no register rows")
    bug_ids = [b for b, _ in bug_rows]
    if len(bug_ids) != len(set(bug_ids)): fails.append("BUG_PREVENTION.md: duplicate bug IDs")
    for b, h in bug_rows:
        if h not in bp_ids: fails.append(f"BUG_PREVENTION {b}: home {h} is not a prompt in BUILD_PLAN")
    for bp in bp_ids:
        files = glob.glob(str(root / "prompts" / f"{bp}-*.md"))
        if files:
            t = pathlib.Path(files[0]).read_text()
            if f"bugs_for.py {bp}" not in t: fails.append(f"{pathlib.Path(files[0]).name}: <bug_guards> must run `python3 scripts/bugs_for.py {bp}`")
            if "<bug_guards>" not in t: fails.append(f"{pathlib.Path(files[0]).name}: missing <bug_guards>")
    cov = f" · bugs {len(bug_ids)} mapped" + f" · coverage F {len([f for f in prio if f in seen])}/{len(prio)} GC {len([g for g in gcs if g in gc_seen])}/{len(gcs)} · prompts written {written}/{len(bp_ids)}"
else:
    fails.append("coverage: FEATURES.md, GUARDRAILS_CODE.md or BUILD_PLAN.md missing")

print(f"messages {len(msgs)} · requirements R1-R{max(reqs, default=0)} · decisions {len(decs)} · asks {len(asks)} · hot words {hot_words}/2000{cov}")
if fails:
    for f in fails: print("FAIL:", f)
    sys.exit(1)
print("PASS: memory follows STANDARDS.md")
