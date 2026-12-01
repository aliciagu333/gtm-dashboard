#!/usr/bin/env python3
"""Fingerprint of the current code state (HEAD + uncommitted changes + untracked files, excluding .verify/).
`pnpm verify:full` writes it into .verify/result.json; the Stop hook recomputes it, so a stale result is rejected."""
import hashlib, os, subprocess
def fingerprint(root):
    def git(*a): return subprocess.run(["git", "-C", root, *a], capture_output=True, timeout=60).stdout
    h = hashlib.sha256()
    h.update(git("rev-parse", "HEAD")); h.update(git("diff", "HEAD", "--binary", "--", ".", ":(exclude).verify"))
    for f in sorted(git("ls-files", "--others", "--exclude-standard").decode().splitlines()):
        if f.startswith(".verify/"): continue
        h.update(f.encode())
        try: h.update(open(os.path.join(root, f), "rb").read())
        except OSError: pass
    return h.hexdigest()
if __name__ == "__main__":
    print(fingerprint(os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()))
