import type { Metadata, Viewport } from "next";
// docs/design/tokens.css is the single source of style values (D88/D102); it also loads the
// open-licensed Geist + JetBrains Mono fonts. globals.css holds only layout rules on top of
// the tokens (no raw colour/size values of its own).
import "../../docs/design/tokens.css";
import "./globals.css";
import "./design-pass.css";
import { ServiceWorker } from "@/components/ServiceWorker";
import { SiteFooter } from "@/components/ds/SiteFooter";
import { TRUSTED_TYPES_POLICY } from "@/lib/app/trusted-types";

export const metadata: Metadata = {
  title: "GTM dashboard",
  description: "A calm, self-learning outbound workspace that runs in your browser.",
  manifest: "/manifest.webmanifest",
  // A declared icon stops browsers probing /favicon.ico, which the static site does not have (404 in the console).
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        {/* Must run before Next's chunk loader sets a script src (SEC-11, D190). The build pins
            this script's hash into the CSP (tooling/csp-inject.mjs). */}
        <script dangerouslySetInnerHTML={{ __html: TRUSTED_TYPES_POLICY }} />
      </head>
      <body>
        {children}
        <SiteFooter />
        <ServiceWorker />
      </body>
    </html>
  );
}
