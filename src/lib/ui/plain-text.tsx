/**
 * The one plain-text renderer for untrusted or model-written text (rail BR-8; AI-31,
 * SEC-10, SEC-50). Model output, reply bodies and scraped text go through PlainText,
 * which renders them as a React text node — React escapes the content, so no HTML,
 * script, SVG or markdown image ever becomes a live element, and nothing is fetched.
 */
import type { ReactElement } from "react";

const TAG = /<\/?[a-z!][\s\S]*?>?/i;
const MD_IMAGE = /!\[[^\]]*\]\([^)]*\)/;
const JS_URI = /javascript:/i;

/** True if the string contains markup we must never render as HTML. For tests/guards. */
export function hasUnsafeMarkup(input: string): boolean {
  return TAG.test(input) || MD_IMAGE.test(input) || JS_URI.test(input);
}

export function PlainText({
  children,
  className,
  testId,
}: {
  children: string;
  className?: string;
  testId?: string;
}): ReactElement {
  // React renders the string as a text node and HTML-escapes it. No dangerouslySetInnerHTML.
  return (
    <span className={className} data-testid={testId}>
      {children}
    </span>
  );
}
