/**
 * Briefing route (design 04 section 3, "Open briefing"): today's briefing, or the weekly review
 * with `?kind=weekly`, in full. The owner's date comes from their profile's time zone.
 */
import { BriefingScreen } from "@/features/home/briefing-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { ownerHeading } from "@/server/modules/access/profile";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";

export const metadata = { title: "Briefing" };

export default async function BriefingPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { kind } = await props.searchParams;
  const userId = await requirePageSession();
  const { today } = await withOwner(getDb(), userId, (tx) => ownerHeading(tx));
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
      <h1 className="text-2xl font-semibold">Briefing</h1>
      <BriefingScreen today={today} kind={kind === "weekly" ? "weekly" : "daily"} />
    </div>
  );
}
