<<<<<<< HEAD
import { GtmApp } from "@/components/GtmApp";

// BP-05b: the account page placeholder (`/accounts/view?id=`); BP-06 builds the real page.
export default function AccountViewPage() {
  return <GtmApp page="account" />;
=======
import { Suspense } from "react";
import { AccountView } from "@/components/accounts/AccountView";

// BP-06: the account page, one fixed route `/accounts/view?id=…` (UI-32, D380). The id is a
// search param read inside this Suspense boundary, so the static export needs no dynamic route.
export default function AccountViewPage() {
  return (
    <Suspense fallback={<p>Loading the account…</p>}>
      <AccountView />
    </Suspense>
  );
>>>>>>> origin/bp-07
}
