import type { Metadata } from "next";
import { GtmApp } from "@/components/GtmApp";

// Google's branding check reads the page as served, before sign-in, so the static title is the app's
// name. GtmApp sets "{Workspace} · Today" (SCREENS_SPEC §1) once a workspace is open.
// The Search Console ownership tag (issue #109): paste Google's real value here, never a made-up one.
const GOOGLE_SITE_VERIFICATION = "";

export const metadata: Metadata = {
  title: "Outbound",
  ...(GOOGLE_SITE_VERIFICATION ? { verification: { google: GOOGLE_SITE_VERIFICATION } } : {}),
};

export default function Home() {
  return <GtmApp page="home" />;
}
