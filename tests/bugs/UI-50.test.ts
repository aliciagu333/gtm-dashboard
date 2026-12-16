// UI-50 (home BP-32): role UI and the merge never disagree in either direction. The control inventory
// maps each contract row to the operation it writes, and both come from the one permissions map.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { CONTROL_OPS, canDo } from "@/lib/permissions/map";

describe("UI-50 contract roles equal the permissions map", () => {
  it("for each BP-32 control, the roles listed in the registry are exactly the roles canDo allows", () => {
    const reg = JSON.parse(readFileSync(path.join(ROOT, "tests/contracts/registry.json"), "utf8")) as { controls: Array<{ id: string; roles?: string[] }> };
    const ids = ["PEOPLE.invite", "PEOPLE.role", "PEOPLE.remove", "PEOPLE.delegate", "PEOPLE.kits", "DRAFT.propose", "WS.redaction", "AWAY.set", "ACCT.owner", "OWNER.handoff", "AUDIT.export"];
    for (const id of ids) {
      const row = reg.controls.find((c) => c.id === id);
      expect(row, id).toBeTruthy();
      const opType = (CONTROL_OPS as Record<string, string>)[id];
      expect(opType, id).toBeTruthy();
      const allowed = (["owner", "admin", "member", "viewer"] as const).filter((r) => canDo(r, opType, { owned: true, delegations: [] }).ok);
      expect([...(row?.roles ?? [])].sort(), id).toEqual([...allowed].sort());
    }
  });
});
