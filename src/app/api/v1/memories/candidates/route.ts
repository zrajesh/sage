/** Lists memories waiting for the owner's review. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listCandidatesResponse } from "@/server/modules/memory/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listCandidatesResponse(await ownerOf(request)))(request);
