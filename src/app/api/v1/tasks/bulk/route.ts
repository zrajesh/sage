/** Applies one change (status, due date, project or delete) to many tasks at once. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { bulkTasksResponse } from "@/server/modules/tasks/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(
  async (request) => await bulkTasksResponse({ request, userId: await ownerOf(request) }),
);
