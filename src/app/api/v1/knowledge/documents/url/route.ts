/** Knowledge documents: add a web page by address. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { ingestUrlResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(
  async (request) => await ingestUrlResponse({ request, userId: await ownerOf(request) }),
);
