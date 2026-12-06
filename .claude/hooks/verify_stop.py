#!/usr/bin/env python3
"""Stop hook (rail BR-5, D107/D108). Always runs the docs validator. When the session claims a prompt is done (its
reply says so, or BUILD_LOG/STATUS gained a pass row), it requires .verify/result.json from `pnpm verify:full` for the
CURRENT code (fingerprint match) with failed == 0. Ordinary pauses (questions, human tasks) are allowed.
After 3 blocks in one session it logs the prompt as FAILING in docs/BUILD_LOG.md itself and lets the session stop."""
import json, os, re, subprocess, sys, datetime, pathlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fingerprint import fingerprint

def out(obj):
    print(json.dumps(obj)); sys.exit(0)
try:
    data = json.load(sys.stdin)
except Exception:
    data = {}
root = pathlib.Path(os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd()))
sid = re.sub(r"[^A-Za-z0-9_-]", "", str(data.get("session_id") or "unknown"))[:80]
state = root / ".git" / "claude" / "stop"
state.mkdir(parents=True, exist_ok=True)
counter = state / sid
msg = str(data.get("last_assistant_message") or "")

def run(cmd):
    try:
        r = subprocess.run(cmd, cwd=root, shell=True, capture_output=True, text=True, timeout=540)
        return r.returncode, (r.stdout + r.stderr)[-3000:]
    except subprocess.TimeoutExpired:
        return 1, f"{cmd}: timed out"

fails = []
# D140: the planning-docs validator no longer blocks a build session; docs upkeep is not build work.
claims = bool(re.search(r"\b(done|complete[d]?|all (tests|checks) pass(ed)?|passing|finished|ready for review)\b", msg, re.I))
_, diff = run("git diff HEAD -- docs/BUILD_LOG.md docs/STATUS.md docs/build-log/; git ls-files --others --exclude-standard -- docs/build-log/ | xargs -r -I{} sh -c 'sed \"s/^/+/\" \"{}\"'")
if re.search(r"^\+.*\b(pass|passing)\b", diff, re.M | re.I):
    claims = True
if claims and (root / "package.json").exists():
    try:
        r = json.loads((root / ".verify" / "result.json").read_text())
        if r.get("fingerprint") != fingerprint(str(root)):
            fails.append("`.verify/result.json` is from older code. Run `pnpm verify:full` on the current code.")
        elif int(r.get("failed", 1)) != 0 or r.get("inactive_rungs_after_activation"):
            fails.append(f"`pnpm verify:full` reported failures or inactive rungs: {r.get('summary', '')}")
    except Exception:
        fails.append("No valid `.verify/result.json`. Run `pnpm verify:full` before saying the prompt is done.")

if not fails:
    counter.write_text("0"); sys.exit(0)
n = int((counter.read_text() if counter.exists() else "0") or 0) + 1
if n > 3:
    counter.write_text("0")
    cur = root / ".verify" / "current_bp"
    bp = cur.read_text().strip() if cur.exists() else "BP-??"
    (root / ".verify").mkdir(exist_ok=True)
    (root / ".verify" / "FAILING").write_text(bp)
    tail = " ".join("\n".join(fails).split())[:600].replace("|", "/")
    with open(root / "docs" / "BUILD_LOG.md", "a") as f:
        f.write(f"| {bp} | {datetime.date.today()} | FAILING (stop hook) | {tail} | open |\n")
    out({"systemMessage": f"{bp} logged as FAILING in docs/BUILD_LOG.md after 3 blocked attempts. Fix it before the next prompt."})
counter.write_text(str(n))
out({"decision": "block", "reason": f"Not done (rail BR-5, attempt {n}/3):\n" + "\n".join(fails)})
