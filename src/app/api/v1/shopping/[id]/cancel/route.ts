/** Cancels a shopping run that has not ended. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { cancelShoppingResponse } from "@/server/modules/shopping/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await cancelShoppingResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
