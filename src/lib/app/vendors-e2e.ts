/**
 * Data vendors the app may offer (BP-30, D630): production lists none. An e2e run may inject the
 * test-only fixture vendor from tests/e2e/_support.ts (window.__GTM_E2E_VENDORS__); it is read only
 * when Playwright set window.__GTM_E2E__ and never in a production build. Nothing here is a vendor.
 */
import { PRODUCTION_VENDORS, type EnrichVendor } from "@/lib/enrich/vendors";

export function appVendors(appEnv: string | undefined, e2e: boolean): readonly EnrichVendor[] {
  if (!e2e || appEnv === "production" || typeof window === "undefined") return PRODUCTION_VENDORS;
  const injected = (window as unknown as { __GTM_E2E_VENDORS__?: unknown }).__GTM_E2E_VENDORS__;
  return Array.isArray(injected) ? [...PRODUCTION_VENDORS, ...(injected as EnrichVendor[])] : PRODUCTION_VENDORS;
}
