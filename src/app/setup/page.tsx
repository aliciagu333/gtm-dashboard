import type { Metadata } from "next";
import { GtmApp } from "@/components/GtmApp";

export const metadata: Metadata = {
  title: "Lane · Setup",
};

// BP-04a: the setup wizard (data-use notice, step 2 "Your company"); BP-04b adds step 3, the sales-cycle question and step 5.
export default function SetupPage() {
  return <GtmApp page="setup" />;
}
