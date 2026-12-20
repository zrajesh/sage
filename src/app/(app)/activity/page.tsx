/**
 * Activity screen. The All tab's first page is loaded on the server (ADR-146), grouped by day in
 * the owner's profile time zone (ADR-149). Without a usable time zone the screen uses the
 * browser's and loads in the browser.
 */
import { runPageSchema } from "@/contracts/activity";
import { ActivityScreen } from "@/features/activity/activity-screen";
import { FIRST_RUNS_PATH } from "@/features/activity/run-list-api";
import { usableTimeZone } from "@/features/activity/zoned-time";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { ownerTimeZone } from "@/server/modules/access/profile";
import { listRunsResponse } from "@/server/modules/usage/endpoints";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";
import { log } from "@/server/platform/http/logger";
import { causeOf } from "@/server/platform/http/handler";

export const metadata = { title: "Activity" };

async function profileTimeZone(userId: string): Promise<string | undefined> {
  try {
    const name = await withOwner(getDb(), userId, ownerTimeZone);
    return usableTimeZone(name) ? name : undefined;
  } catch (error) {
    log("warn", "page.initial_data_failed", causeOf(error));
    return undefined;
  }
}

export default async function ActivityPage() {
  const userId = await requirePageSession();
  const [timeZone, runs] = await Promise.all([
    profileTimeZone(userId),
    initialData(
      () => listRunsResponse({ request: pageRequest(FIRST_RUNS_PATH), userId }),
      runPageSchema,
    ),
  ]);
  // Server-grouped rows need the owner's zone; without it the browser loads and groups them.
  return <ActivityScreen initial={{ timeZone, runs: timeZone === undefined ? undefined : runs }} />;
}
