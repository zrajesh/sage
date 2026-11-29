/** Rebuild documents indexed with an older embedding model. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { reindexStaleResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(
  async (request) => await reindexStaleResponse({ request, userId: await ownerOf(request) }),
);
