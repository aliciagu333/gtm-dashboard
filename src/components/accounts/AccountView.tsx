"use client";

/**
 * Reads `?id=` for the one fixed account route (UI-32, D380). useSearchParams must sit inside a
 * Suspense boundary for the static export; src/app/accounts/view/page.tsx provides it.
 */
import { useSearchParams } from "next/navigation";
import { GtmApp } from "../GtmApp";

export function AccountView() {
  const id = useSearchParams().get("id");
  return <GtmApp page="account" accountId={id && id.trim() ? id.trim() : null} />;
}
