/**
 * Component gallery for visual and accessibility checks. Only served when test sign-in is enabled
 * (never in production); otherwise it is a 404.
 */
import { notFound } from "next/navigation";
import { getConfig } from "@/server/platform/config/config";
import { Gallery } from "./gallery";

export const dynamic = "force-dynamic";

export default function ComponentGalleryPage() {
  if (!getConfig().isTestSignInEnabled) notFound();
  return <Gallery />;
}
