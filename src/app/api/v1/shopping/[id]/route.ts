/** One shopping run: its progress, its question, or its comparison when done. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { getShoppingResponse } from "@/server/modules/shopping/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await getShoppingResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);
