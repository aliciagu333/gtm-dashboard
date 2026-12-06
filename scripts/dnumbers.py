"""D# numbering rule (D177). Every unbuilt prompt owns a fixed block of D# numbers
(docs/build_queue.json "d_block"); all other threads take numbers from the shared
sequence = every whole number >= 1 that is in no block. Unused numbers inside a block are
allowed gaps. The shared sequence must have no gaps; duplicates always fail."""
import json, re

def reserved_numbers(queue_text):
    try:
        q = json.loads(queue_text)
    except Exception:
        return set()
    out = set()
    for row in q.get("prompts", []):
        m = re.fullmatch(r"D(\d+)-D(\d+)", str(row.get("d_block", "")))
        if m:
            out.update(range(int(m.group(1)), int(m.group(2)) + 1))
    return out

def decision_number_problems(nums, reserved):
    if len(nums) != len(set(nums)):
        return ["decisions: duplicate IDs"]
    shared = sorted(n for n in nums if n not in reserved)
    expected, n = [], 1
    while len(expected) < len(shared):
        if n not in reserved:
            expected.append(n)
        n += 1
    if shared != expected:
        top = max(shared[-1], expected[-1])
        missing = [n for n in range(1, top + 1) if n not in reserved and n not in set(shared)]
        return [f"decisions: IDs not consecutive outside the d_blocks ({len(missing)} missing, first {missing[:5]})"]
    return []
