/** Project detail screen. The project is loaded on the server (ADR-146). */
import { projectDetailSchema } from "@/contracts/projects";
import { ProjectScreen } from "@/features/projects/project-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { getProjectResponse } from "@/server/modules/projects/endpoints";
import { projectTaskReader } from "@/server/modules/tasks/service";
import { initialData } from "@/server/platform/http/initial-data";

type Params = Promise<{ id: string }>;

export default async function ProjectPage({ params }: { params: Params }) {
  const [{ id }, userId] = await Promise.all([params, requirePageSession()]);
  const initial = await initialData(
    () => getProjectResponse({ userId, id, tasks: projectTaskReader }),
    projectDetailSchema,
  );
  return <ProjectScreen projectId={id} initial={initial} />;
}
