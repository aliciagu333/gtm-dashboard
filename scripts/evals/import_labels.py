#!/usr/bin/env python3
"""Import a filled labelling sheet (EVALS section 1 rule 3; D553).

Reads the CSV from export_labeling_sheet.py after Alicia filled the `label` column and writes
private/evals/<set>/labels.json with label_source "founder". private/ is gitignored, so founder
labels never reach the public repo; this script never writes into tests/evals.

    python3 scripts/evals/import_labels.py --set E5 --judge voice --csv private/evals/E5/E5-voice-sheet.csv

Python standard library only, no network.
"""
import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
YES = {"yes", "y", "true", "1", "pass"}
NO = {"no", "n", "false", "0", "fail"}


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--set", required=True)
    ap.add_argument("--judge", help="for E5: the judge these labels are for")
    ap.add_argument("--csv", required=True, help="the filled sheet")
    a = ap.parse_args(argv)

    labels, skipped, unclear = [], 0, []
    with Path(a.csv).open(newline="", encoding="utf-8") as f:
        rows = [r for r in csv.reader(f) if r and not r[0].startswith("#")]
    if not rows or rows[0][:1] != ["item_id"]:
        print("The sheet has no item_id header row.", file=sys.stderr)
        return 1
    header = rows[0]
    li, ii = header.index("label"), header.index("item_id")
    for r in rows[1:]:
        raw = (r[li] if li < len(r) else "").strip().lower()
        if raw == "":
            skipped += 1
        elif raw in YES or raw in NO:
            labels.append({"itemId": r[ii], "label": raw in YES, "source": "founder"})
        else:
            unclear.append(r[ii])

    out_dir = ROOT / "private" / "evals" / a.set
    if (ROOT / "tests") in out_dir.parents:
        print("Refusing to write labels under tests/.", file=sys.stderr)
        return 1
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / (f"labels-{a.judge}.json" if a.judge else "labels.json")
    out.write_text(json.dumps({"set": a.set, "judge": a.judge, "label_source": "founder", "labels": labels}, indent=2) + "\n", "utf-8")
    print(f"Imported {len(labels)} labels to {out} ({skipped} left empty, {len(unclear)} unclear: {', '.join(unclear[:5])})")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
