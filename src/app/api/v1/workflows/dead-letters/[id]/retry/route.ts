/** Queues a dead-letter item again with fresh attempts. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { retryDeadLetterResponse } from "@/server/modules/workflows/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await retryDeadLetterResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
