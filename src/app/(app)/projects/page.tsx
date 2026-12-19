/** Projects screen. The active projects (the screen's first tab) are loaded on the server. */
import { projectItems } from "@/features/projects/api";
import { ProjectsScreen } from "@/features/projects/projects-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { listProjectsResponse } from "@/server/modules/projects/endpoints";
import { projectTaskReader } from "@/server/modules/tasks/service";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";

export default async function ProjectsPage() {
  const userId = await requirePageSession();
  const initial = await initialData(
    () =>
      listProjectsResponse({
        request: pageRequest("/api/v1/projects?status=active"),
        userId,
        tasks: projectTaskReader,
      }),
    projectItems,
  );
  return <ProjectsScreen initial={initial} />;
}
