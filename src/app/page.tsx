import type { Metadata } from "next";
import { GtmApp } from "@/components/GtmApp";

// Google's branding check reads the page as served, before sign-in, so the static title is the app's
// name. GtmApp sets "{Workspace} · Today" (SCREENS_SPEC §1) once a workspace is open.
// The Search Console ownership tag (issue #109). Public by design. Keep it: Google re-checks it.
const GOOGLE_SITE_VERIFICATION = "QZXZi2hxNj8sY5sxhr7TWcqOMiUXSL4RdNGdtZs2IZM";

export const metadata: Metadata = {
  title: "Outbound",
  verification: { google: GOOGLE_SITE_VERIFICATION },
};

export default function Home() {
  return <GtmApp page="home" />;
}
