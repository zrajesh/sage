/** Watches the price of a product in a finished shopping comparison (SHOP-6). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { watchPriceResponse } from "@/server/modules/shopping/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await watchPriceResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
