import type { Metadata } from "next";
import { GtmApp } from "@/components/GtmApp";

// "{Workspace} · Today" (SCREENS_SPEC §1). v1 has one founder/workspace (Lane, D118).
export const metadata: Metadata = {
  title: "Lane · Today",
};

export default function Home() {
  return <GtmApp page="home" />;
}
