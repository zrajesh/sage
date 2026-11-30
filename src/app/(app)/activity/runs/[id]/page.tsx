/** One run's detail: header, approvals and step timeline. */
import { RunDetailScreen } from "@/features/activity/run-detail-screen";

type Params = Promise<{ id: string }>;

export default async function RunDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  return <RunDetailScreen runId={id} />;
}
