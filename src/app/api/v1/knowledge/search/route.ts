/** Knowledge search: hybrid keyword and vector search over ready documents. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { searchResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await searchResponse({ request, userId: await ownerOf(request) }),
);
