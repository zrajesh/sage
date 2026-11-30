/** Lists and creates projects. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { createProjectResponse, listProjectsResponse } from "@/server/modules/projects/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listProjectsResponse({ request, userId: await ownerOf(request) }),
);

export const POST = route(
  async (request) => await createProjectResponse({ request, userId: await ownerOf(request) }),
);
