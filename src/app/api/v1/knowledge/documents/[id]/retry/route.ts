/** Retries a failed knowledge document. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { retryDocumentResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await retryDocumentResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
