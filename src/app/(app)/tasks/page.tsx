/** Tasks screen. The Inbox view without filters (the screen's first view) is loaded on the server. */
import { taskListSchema } from "@/contracts/tasks";
import { TasksScreen } from "@/features/tasks/tasks-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { listTasksResponse } from "@/server/modules/tasks/endpoints";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";

export default async function TasksPage() {
  const userId = await requirePageSession();
  const initial = await initialData(
    () => listTasksResponse({ request: pageRequest("/api/v1/tasks?view=inbox"), userId }),
    taskListSchema,
  );
  return <TasksScreen initial={initial} />;
}
