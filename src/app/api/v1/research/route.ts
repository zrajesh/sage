/** Lists the owner's research and starts a new run. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listResearchResponse, startResearchResponse } from "@/server/modules/research/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listResearchResponse({ request, userId: await ownerOf(request) }))(
    request,
  );

export const POST = (request: Request) =>
  route(async () => await startResearchResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
