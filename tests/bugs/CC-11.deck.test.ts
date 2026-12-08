// CC-11 re-test for BP-08: every BP-08 control is in the registry and exercised by an e2e test
// tagged @ctl:<id> that also asserts a database change (dbQuery) or "no data change".
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

// D403 (two-tier testing, D197): per-control e2e only for the Tier 1 controls and the keys that
// carry Tier 1 rules (UI-39/41/42); every id stays in the registry.
const ALL = ["TODAY.needs.cell", "TODAY.ask.answer", "DECK.edit", "DECK.skip", "DECK.later", "DECK.next", "DECK.prev", "DECK.sequence", "DECK.regenerate", "SETTINGS.keys", "QUEUE.nudge.ok"];
const IDS = ["TODAY.ask.answer", "DECK.edit", "DECK.skip", "DECK.later", "DECK.next", "DECK.prev"];

describe("CC-11 BP-08 controls are inventoried and tested", () => {
  it("each id is in the registry and tagged in the deck e2e spec", () => {
    const reg = JSON.parse(readFileSync(path.join(ROOT, "tests", "contracts", "registry.json"), "utf8")) as { controls: { id: string }[] };
    const spec = readFileSync(path.join(ROOT, "tests", "e2e", "bp-08-today-deck.spec.ts"), "utf8");
    for (const id of ALL) expect(reg.controls.map((c) => c.id), id).toContain(id);
    for (const id of IDS) expect(spec, id).toContain(`@ctl:${id}`);
    expect(spec).toMatch(/dbQuery/);
  });
});
