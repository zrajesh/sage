/** The documents in one project's collection. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { projectDocumentsResponse } from "@/server/modules/projects/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await projectDocumentsResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);
