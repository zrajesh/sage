/** Monitoring route (design 04 section 19): read on the server, rendered without client loading. */
import { evaluationNoticeOf } from "@/contracts/monitoring";
import { MonitoringView } from "@/features/monitoring/monitoring-view";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { monitoringPageResult } from "@/server/modules/monitoring/endpoints";

export const metadata = { title: "Monitoring" };

export default async function MonitoringPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const userId = await requirePageSession();
  const { evaluation } = await searchParams;
  return (
    <MonitoringView
      result={await monitoringPageResult(userId)}
      notice={evaluationNoticeOf(evaluation)}
    />
  );
}
