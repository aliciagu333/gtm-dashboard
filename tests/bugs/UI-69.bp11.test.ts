// UI-69 re-test for BP-11 (home BP-12b): the region rule table works from country codes and the
// Owner's five choices, never from a UTC offset or a time-zone abbreviation ("PST", "UTC+1",
// "GMT" stay unknown), so a time-zone guess can never decide which law applies.
import { describe, it, expect } from "vitest";
import { regionForCountry } from "@/lib/compliance/region";

describe("UI-69 region is not inferred from offsets or abbreviations", () => {
  it("offsets and zone abbreviations are unknown; ISO country codes map", () => {
    for (const v of ["PST", "UTC+1", "GMT", "+01:00", "Europe/Lisbon", "CET"]) expect({ v, r: regionForCountry(v) }).toEqual({ v, r: "unknown" });
    expect(regionForCountry("pt")).toBe("eu");
    expect(regionForCountry("GB")).toBe("uk");
  });
});
