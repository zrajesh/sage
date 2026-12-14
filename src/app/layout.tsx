/** Root layout. Responsibility: document shell and global styles only. */
import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { ReactNode } from "react";
import "./globals.css";
import { SPLASH_DARK, SPLASH_LIGHT } from "./manifest";

export const metadata: Metadata = {
  title: "Sage",
  applicationName: "Sage",
  appleWebApp: { capable: true, title: "Sage", statusBarStyle: "default" },
};

/** The status bar follows the page background in each theme (design 06: installed app). */
export const viewport: Viewport = {
  // Android Chrome shrinks the page for the on-screen keyboard; Safari is handled by keyboard-inset.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: SPLASH_LIGHT },
    { media: "(prefers-color-scheme: dark)", color: SPLASH_DARK },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
