import { GtmApp } from "@/components/GtmApp";

// BP-03d: the test-only start route for a bulk run (estimate, first-run cap of 10, Start and
// Cancel). It renders the estimate only under Playwright (window.__GTM_E2E__). The real button is
// "Research more accounts" on the Accounts screen (BP-05b); this route stays as the harness for
// BulkEstimate's reserve and cancel tests (D378).
export default function BulkRunTestPage() {
  return <GtmApp page="bulk" />;
}
