import type { Metadata, Viewport } from "next";
// docs/design/tokens.css is the single source of style values (D88/D102); it also loads the
// open-licensed Geist + JetBrains Mono fonts. globals.css holds only layout rules on top of
// the tokens (no raw colour/size values of its own).
import "../../docs/design/tokens.css";
import "./globals.css";
import { ServiceWorker } from "@/components/ServiceWorker";
import { SiteFooter } from "@/components/ds/SiteFooter";

export const metadata: Metadata = {
  title: "GTM dashboard",
  description: "A calm, self-learning outbound workspace that runs in your browser.",
  manifest: "/manifest.webmanifest",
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
      <body>
        {children}
        <SiteFooter />
        <ServiceWorker />
      </body>
    </html>
  );
}
