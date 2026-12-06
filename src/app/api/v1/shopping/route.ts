/** Lists the owner's shopping research and starts a new run. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listShoppingResponse, startShoppingResponse } from "@/server/modules/shopping/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listShoppingResponse({ request, userId: await ownerOf(request) }))(
    request,
  );

export const POST = (request: Request) =>
  route(async () => await startShoppingResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
