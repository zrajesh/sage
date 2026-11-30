/**
 * Web app manifest (architecture 05 section 9, design 06: installed app). Standalone display,
 * splash and status bar colours from the background tokens. Colours are hex because manifests take
 * no CSS functions. Public: default (the manifest), SPLASH_LIGHT, SPLASH_DARK.
 */
import type { MetadataRoute } from "next";

/** `--bg` (light) from tokens.css as hex. */
export const SPLASH_LIGHT = "#fafafb";
/** `--bg` (dark) from tokens.css as hex. */
export const SPLASH_DARK = "#0a0a0c";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Sage",
    short_name: "Sage",
    description: "Your personal assistant for notes, tasks and research.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: SPLASH_LIGHT,
    theme_color: SPLASH_LIGHT,
    // Another app's Share opens Quick capture with the shared text filled in (design 06).
    share_target: {
      action: "/capture",
      method: "get",
      params: { title: "title", text: "text", url: "url" },
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
