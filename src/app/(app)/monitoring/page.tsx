/** Monitoring route (design 04 section 19): read on the server, rendered without client loading. */
import { MonitoringView } from "@/features/monitoring/monitoring-view";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { monitoringPageResult } from "@/server/modules/monitoring/endpoints";

export const metadata = { title: "Monitoring" };

export default async function MonitoringPage() {
  const userId = await requirePageSession();
  return <MonitoringView result={await monitoringPageResult(userId)} />;
}
