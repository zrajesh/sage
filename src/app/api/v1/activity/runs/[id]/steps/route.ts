/** Lists one run's steps in order, a page at a time. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listRunStepsResponse } from "@/server/modules/usage/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await listRunStepsResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
