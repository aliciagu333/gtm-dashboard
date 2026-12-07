import type { Metadata } from "next";
import { GtmApp } from "@/components/GtmApp";

export const metadata: Metadata = {
  title: "Lane · Setup",
};

// BP-04b host for setup steps 3, the sales-cycle question and 5; BP-04a's wizard takes over this route.
export default function SetupPage() {
  return <GtmApp page="setup" />;
}
