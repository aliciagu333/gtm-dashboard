import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GTM dashboard",
  description: "A calm, self-learning outbound workspace that runs in your browser.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
