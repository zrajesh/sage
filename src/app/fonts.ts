/**
 * Fonts (design 01). Geist Sans comes preloaded from the package: it sets every screen's text and
 * its largest paint. Geist Mono is declared here with the package's own file and settings but is not
 * preloaded: it only sets code, IDs and numbers in tables, and preloading its 70 KB on every route
 * competed with the route's JavaScript on slow phone networks (task 9.5, ADR-146). It loads when a
 * screen first shows monospaced text, with the system monospace font until then.
 */
import localFont from "next/font/local";

export const GeistMono = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  adjustFontFallback: false,
  preload: false,
  fallback: [
    "ui-monospace",
    "SFMono-Regular",
    "Roboto Mono",
    "Menlo",
    "Monaco",
    "Liberation Mono",
    "DejaVu Sans Mono",
    "Courier New",
    "monospace",
  ],
  weight: "100 900",
});
