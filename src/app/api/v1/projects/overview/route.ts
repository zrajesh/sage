/** Active projects with health and next action, for Home's Project health card. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { projectOverviewResponse } from "@/server/modules/projects/endpoints";
import { projectTaskReader } from "@/server/modules/tasks/service";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) =>
    await projectOverviewResponse({
      request,
      userId: await ownerOf(request),
      tasks: projectTaskReader,
    }),
);
