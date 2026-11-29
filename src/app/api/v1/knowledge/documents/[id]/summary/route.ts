/** Summarize one knowledge document. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { summaryResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await summaryResponse({ request, userId: await ownerOf(request), id: (await params).id }),
  )(request);
