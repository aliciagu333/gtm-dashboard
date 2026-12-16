// BP-30 fixture enrichment vendor (D630). It lives only under tests/support and is injected by tests
// and the control-inventory run; it is never bundled, and production lists no vendor.
export const FIXTURE_VENDOR_ID = "fixture";
export const GOOD_KEY = ["fx", "good", "key"].join("-");

export function createFixtureVendor(o: { linkedinFields?: boolean } = {}) {
  const calls: Array<{ key: string; domain: string }> = [];
  return {
    id: FIXTURE_VENDOR_ID,
    name: "Fixture Data Co",
    noLinkedInStatement: "No data we return is derived from LinkedIn.",
    freeTierNoCard: true,
    costPerAccountUsd: 0.01,
    calls,
    async enrich(key: string, domain: string) {
      calls.push({ key, domain });
      if (key !== GOOD_KEY) return { ok: false as const, status: 401 };
      const fields: Record<string, unknown> = {
        employees: 42,
        hq_city: "Austin",
        source_url: `https://fixture-data.example.com/c/${domain}`,
      };
      if (o.linkedinFields) {
        fields.linkedin_url = "https://www.linkedin.com/company/acme";
        fields.notes = "see https://linkedin.com/in/someone for more";
      }
      return { ok: true as const, status: 200, fields };
    },
  };
}
