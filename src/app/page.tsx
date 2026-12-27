import type { Metadata } from "next";
import { GtmApp } from "@/components/GtmApp";
import { StatusLine } from "@/components/ds/StatusLine";
import { Brand } from "@/components/ds/Brand";

// "{Workspace} · Today" (SCREENS_SPEC §1), then the app's name, which Google's branding check looks
// for in the page as served (issue #109). v1 has one founder/workspace (Lane, D118).
// The Search Console ownership tag (issue #109). Public by design. Keep it: Google re-checks it.
const GOOGLE_SITE_VERIFICATION = "QZXZi2hxNj8sY5sxhr7TWcqOMiUXSL4RdNGdtZs2IZM";

export const metadata: Metadata = {
  title: "Lane · Today · Outbound",
  verification: { google: GOOGLE_SITE_VERIFICATION },
};

export default function Home() {
  // Built here, not in GtmApp, so it is served as HTML and adds no script (issue #109): the app's
  // name and what it does are readable before anything runs.
  const loading = (
    <div className="signin-page">
      <div className="signin">
        <Brand />
        <p className="wrap signin-value">Find the companies that fit, and get outreach drafts you approve before anything sends.</p>
        <StatusLine message="Loading your workspace…" />
      </div>
    </div>
  );
  return <GtmApp page="home" loading={loading} />;
}
