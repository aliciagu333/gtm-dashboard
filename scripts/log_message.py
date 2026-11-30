#!/usr/bin/env python3
"""Append Alicia's message verbatim to private/USER_MESSAGES_VERBATIM.md with the next M# and today's date.
Usage: python3 scripts/log_message.py < message.txt   (or pipe text in). Prints the new M#."""
import re, sys, pathlib, datetime
root = pathlib.Path(__file__).resolve().parent.parent
log = root / "private" / "USER_MESSAGES_VERBATIM.md"
text = sys.stdin.read().strip("\n")
if not text.strip():
    sys.exit("No message text on stdin.")
existing = log.read_text() if log.exists() else "# Alicia's messages, verbatim (append-only, private)\n"
nums = [int(n) for n in re.findall(r"^## M(\d+)", existing, re.M)]
n = (max(nums) if nums else 0) + 1
date = sys.argv[1] if len(sys.argv) > 1 else datetime.date.today().isoformat()
log.parent.mkdir(exist_ok=True)
log.write_text(existing.rstrip("\n") + f"\n\n---\n## M{n} — {date}\n{text}\n")
print(f"M{n}")
