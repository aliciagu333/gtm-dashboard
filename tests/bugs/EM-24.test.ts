// EM-24 (BP-09b, D420): Google caps an unverified app at 100 users. Nothing counts founders
// (no analytics, D118), so Alicia types google_users into status.json from the Cloud console;
// the production deploy check warns at 90+ while unverified and writes "N of 100 founders" to
// the internal status line (deploy job summary). No page shows it to founders.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { googleStatusCheck } from "../../tooling/ops/google-status.mjs";
import { walk } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

const s = (google_users: number, google_verification = "unverified") => ({
  sending: "on",
  message: "",
  google_consent_status: "in_production",
  google_users,
  google_verification,
});

describe("EM-24 the 100-founder cap is watched before it bites", () => {
  it("warns at 90 and above while unverified; ok below 90 or once verified", () => {
    expect(googleStatusCheck(s(90)).level).toBe("warn");
    expect(googleStatusCheck(s(99)).level).toBe("warn");
    expect(googleStatusCheck(s(100)).level).not.toBe("ok");
    expect(googleStatusCheck(s(89)).level).toBe("ok");
    expect(googleStatusCheck(s(250, "verified")).level).toBe("ok");
  });

  it("the line says 'N of 100 founders' in plain words", () => {
    expect(googleStatusCheck(s(93)).line).toMatch(/93 of 100 founders/);
  });

  it("a missing or non-numeric google_users is a warning, never a silent pass", () => {
    const { google_users: _drop, ...rest } = s(1);
    void _drop;
    expect(googleStatusCheck(rest).level).toBe("warn");
    expect(googleStatusCheck({ ...s(1), google_users: "many" }).level).toBe("warn");
  });

  it("no founder-facing page shows the founder count", () => {
    const files = walk([path.join(ROOT, "src", "app"), path.join(ROOT, "src", "components")], { exts: [".ts", ".tsx"] });
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/google_users|of 100 founders/);
  });
});
