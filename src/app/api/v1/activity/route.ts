/** Lists the owner's agent runs, newest first. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listRunsResponse } from "@/server/modules/usage/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listRunsResponse({ request, userId: await ownerOf(request) }),
);
