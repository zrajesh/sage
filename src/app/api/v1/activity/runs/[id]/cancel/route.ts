/** Asks an unfinished run to stop at its next checkpoint. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { cancelRunResponse } from "@/server/modules/usage/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await cancelRunResponse({ request, userId: await ownerOf(request), id: (await params).id }),
  )(request);
