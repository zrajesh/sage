/** Rebuild one knowledge document's search index with the current embedding model. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { reindexDocumentResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await reindexDocumentResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
