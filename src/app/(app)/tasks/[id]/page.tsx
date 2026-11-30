/** One task on a page of its own. */
import { TaskPage } from "@/features/tasks/task-page";

type Params = Promise<{ id: string }>;

export default async function TaskDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  return <TaskPage taskId={id} />;
}
