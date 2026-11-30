/** Lists tasks by view and creates tasks. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { createTaskResponse, listTasksResponse } from "@/server/modules/tasks/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listTasksResponse({ request, userId: await ownerOf(request) }),
);

export const POST = route(
  async (request) => await createTaskResponse({ request, userId: await ownerOf(request) }),
);
