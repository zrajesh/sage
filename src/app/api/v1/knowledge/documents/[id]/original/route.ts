/** Download a knowledge document's stored original (owner only). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { originalResponse } from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await originalResponse({ request, userId: await ownerOf(request), id: (await params).id }),
  )(request);
