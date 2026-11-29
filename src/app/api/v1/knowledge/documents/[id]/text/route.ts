/** One knowledge document's extracted text by passage, for the document view. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { documentTextResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await documentTextResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
