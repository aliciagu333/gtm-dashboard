/**
 * Site footer (BP-09b, contract HELP.privacy): Privacy and Terms links on every page, for the
 * Owner and for visitors who are not signed in. Next links navigate inside the app, so a page
 * still loading its database is not cut off mid-download by a full page load. No prefetch (D263):
 * in WebKit a full page load cancels the prefetch, which Next reports as an uncaught error.
 */
import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <ul className="site-footer-links">
        <li>
          <Link href="/privacy/" prefetch={false} data-contract="HELP.privacy">
            Privacy
          </Link>
        </li>
        <li>
          <Link href="/terms/" prefetch={false}>
            Terms
          </Link>
        </li>
      </ul>
    </footer>
  );
}
