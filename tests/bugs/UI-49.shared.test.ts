// UI-49 (home BP-32): the screen and the merge agree for every role and operation, and a refused
// control carries a reason (greyed with "Needs Owner — ask {name}"), never a bare disabled button.
import { describe, expect, it } from "vitest";
import { PERMISSION_MAP, canDo } from "@/lib/permissions/map";

describe("UI-49 one policy drives screen and merge", () => {
  it("every refusal for Admin and Member has a reason; Viewer refusals hide the control", () => {
    for (const row of PERMISSION_MAP as Array<{ op: string | null }>) {
      if (!row.op) continue;
      for (const role of ["admin", "member"] as const) {
        const r = canDo(role, row.op, { owned: false, delegations: [] });
        if (!r.ok) {
          expect(r.display, `${role} ${row.op}`).toBe("greyed");
          expect(r.reason, `${role} ${row.op}`).toMatch(/\S/);
        }
      }
      const v = canDo("viewer", row.op, { owned: false, delegations: [] });
      if (!v.ok) expect(v.display, `viewer ${row.op}`).toBe("hidden");
    }
  });
});
