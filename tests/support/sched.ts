// BP-12b tests-first helpers (tests-ahead draft, D461): an independent oracle for local time
// (Intl only, no product code), the zones the DST property runs over, and a scheduling world
// built on BP-12a's gate world (tests/support/gate.ts) with recipients in named zones.
import { gateWorld, type GateWorld } from "./gate";
import type { OutreachSeed } from "./outreach";

export { DEVICE, OTHER_DEVICE, T0, HOUR, MIN, ZONE, FOUNDER, ALLOWLIST, TODAY, lease, session, setCount, getCount, type GateWorld } from "./gate";
export { DAY, local, inDefaultWindow, at, ZONES20, DST } from "./tz";

/** A gate world whose first person lives in `zone` (people.time_zone, D461) and whose account HQ is `hq`. */
export async function zoneWorld(zone: string | null, hq: string | null = null, o: OutreachSeed = {}): Promise<GateWorld> {
  return gateWorld({ hqTimeZone: hq, people: [{ email: "dana@example.com", timeZone: zone }], ...o });
}
