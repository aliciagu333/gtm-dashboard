#!/usr/bin/env python3
"""Export a labelling sheet for one eval set (EVALS section 1 rule 3, section 3 step 3; D553).

Writes a CSV that Alicia opens in Google Sheets (File > Import) and fills in. The first rows are a
short guide; then one row per item with an empty `label` column. Claude never fills labels in.

    python3 scripts/evals/export_labeling_sheet.py --set E5 --judge voice
    python3 scripts/evals/export_labeling_sheet.py --set E2 --out private/evals/E2/sheet.csv

Items come from tests/evals/<set>/cases.json (synthetic, public) and, when it exists,
private/evals/<set>/items.json (private, gitignored). E5 has no public cases: its items are drawn
from E1 to E4 for the chosen judge. Python standard library only, no network.
"""
import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JUDGES = ("voice", "stage_stance", "creepy", "answers_question")
QUESTIONS = {
    "voice": "Does this draft sound like the founder wrote it?",
    "stage_stance": "Does this draft fit the company's stage (claims, proof, ask)?",
    "creepy": "Is this personalisation creepy (private life, tracking, too personal)?",
    "answers_question": "Does this reply answer what the prospect asked?",
    "E1": "Should the reply drafter answer this reply (a person, not an opt-out, not an auto-reply)?",
    "E2": "Is this draft on the founder's voice?",
    "E3": "Is this draft good to send as is?",
    "E4": "Is the criterion met, with a source that shows it?",
}
# E5 items per judge: which public sets they are drawn from.
E5_SOURCES = {"voice": ["E2"], "stage_stance": ["E3"], "creepy": ["E3"], "answers_question": ["E1"]}


def load_items(set_name: str) -> list[dict]:
    items = []
    public = ROOT / "tests" / "evals" / set_name / "cases.json"
    if public.exists():
        for c in json.loads(public.read_text("utf-8"))["cases"]:
            items.append({"item_id": f"{set_name}:{c['id']}", "text": c["input"], "context": ", ".join(c.get("tags", []))})
    private = ROOT / "private" / "evals" / set_name / "items.json"
    if private.exists():
        for it in json.loads(private.read_text("utf-8")):
            items.append({"item_id": f"{set_name}:{it['id']}", "text": it["text"], "context": it.get("context", "")})
    return items


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--set", required=True, help="eval set, e.g. E5 or E2")
    ap.add_argument("--judge", choices=JUDGES, help="for E5: which judge the labels are for")
    ap.add_argument("--out", help="CSV path (default private/evals/<set>/<set>[-judge]-sheet.csv)")
    a = ap.parse_args(argv)

    if a.set == "E5":
        if not a.judge:
            ap.error("--judge is required for E5")
        items = [i for s in E5_SOURCES[a.judge] for i in load_items(s)]
        question = QUESTIONS[a.judge]
    else:
        items = load_items(a.set)
        question = QUESTIONS.get(a.set, "Should this item pass?")
    if not items:
        print(f"No items found for {a.set}.", file=sys.stderr)
        return 1

    name = f"{a.set}-{a.judge}" if a.judge else a.set
    out = Path(a.out) if a.out else ROOT / "private" / "evals" / a.set / f"{name}-sheet.csv"
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["# GUIDE", f"Set {a.set}" + (f", judge {a.judge}" if a.judge else ""), question, ""])
        w.writerow(["# GUIDE", "Fill the label column with yes or no. Leave it empty to skip an item.", "Partial sheets are fine.", ""])
        w.writerow(["# GUIDE", "Example: a short, plain draft in your own words", "-> yes", ""])
        w.writerow(["# GUIDE", "Example: 'I hope this finds you well, allow me to introduce...'", "-> no", ""])
        w.writerow(["item_id", "text", "context", "label"])
        for it in items:
            w.writerow([it["item_id"], it["text"], it["context"], ""])
    print(f"Wrote {len(items)} items to {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
