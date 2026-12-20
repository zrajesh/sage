/** Root layout. Responsibility: document shell and global styles only. */
import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { THEME_SCRIPT } from "@/features/shell/theme-script";
import { CSP_HEADER, policyNonce } from "@/server/platform/http/content-security";
import { GeistMono } from "./fonts";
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

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Pages render per request (ADR-140), so reading this request's nonce costs nothing extra.
  const nonce = policyNonce((await headers()).get(CSP_HEADER));
  return (
    // The inline script sets data-theme before hydration, so React must not flag that attribute.
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Static string with no owner input; applies the stored theme before the first paint. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
