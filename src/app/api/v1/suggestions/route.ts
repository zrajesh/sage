/** The owner's open suggestions. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listSuggestionsResponse } from "@/server/modules/suggestions/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listSuggestionsResponse({ userId: await ownerOf(request) }))(request);
