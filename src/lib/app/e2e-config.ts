/**
 * The e2e config reader and the drills' clock, split from fakes-bridge so the app's first load
 * carries only these few lines; the fakes themselves load when a test asks for them (UI-92, D210).
 * Honoured only outside a production build (defense in depth).
 */
import type { E2EConfig } from "./fakes-bridge";
import { shiftClock } from "@/lib/clock";

/** BP-13b drills: run the app's clock as far ahead as the drills moved it (kept in localStorage
 * "gtm-drill:clock" across reloads). Called before anything reads the time; drill mode only. */
export function applyDrillClock(): void {
  let ms = 0;
  try {
    ms = Number(JSON.parse(localStorage.getItem("gtm-drill:clock") ?? "0")) || 0;
  } catch {
    ms = 0;
  }
  shiftClock(ms);
}

export function readE2EConfig(appEnv: string | undefined): E2EConfig | null {
  if (typeof window === "undefined") return null;
  if (appEnv === "production") return null;
  const c = (window as unknown as { __GTM_E2E__?: unknown }).__GTM_E2E__;
  return c && typeof c === "object" ? (c as E2EConfig) : null;
}
