import { GtmApp } from "@/components/GtmApp";

// BP-03d: the test-only start route for a bulk run (estimate, first-run cap of 10, Start and
// Cancel). It renders the estimate only under Playwright (window.__GTM_E2E__); BP-05b adds the
// real button on the Accounts screen.
export default function BulkRunTestPage() {
  return <GtmApp page="bulk" />;
}
