/**
 * Quick capture page (design 04 section 22). Also the share target: another app's shared title,
 * text and link arrive as query parameters and fill the field; nothing is saved until Save.
 */
import { CaptureScreen } from "@/features/capture/capture-screen";

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CapturePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const shared = ["title", "text", "url"].map((name) => first(params[name]));
  return <CaptureScreen shared={shared} />;
}
