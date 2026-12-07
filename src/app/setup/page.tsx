import type { Metadata } from "next";
import { GtmApp } from "@/components/GtmApp";

export const metadata: Metadata = {
  title: "Lane · Setup",
};

// BP-04a: the setup wizard (data-use notice, step 2 "Your company"; later prompts add steps).
export default function SetupPage() {
  return <GtmApp page="setup" />;
}
