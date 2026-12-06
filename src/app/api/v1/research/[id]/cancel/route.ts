/** Cancels a research run that has not ended. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { cancelResearchResponse } from "@/server/modules/research/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await cancelResearchResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
