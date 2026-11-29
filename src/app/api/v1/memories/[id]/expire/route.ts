/** Marks one memory as expired: kept in history, never used again. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { expireMemoryResponse } from "@/server/modules/memory/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  route(
    async () =>
      await expireMemoryResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
