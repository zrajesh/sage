/** The owner's suggestions, ranked: open by default, or muted with `?status=muted`. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listSuggestionsResponse } from "@/server/modules/suggestions/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listSuggestionsResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
