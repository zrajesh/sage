/** Deletes one memory. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { deleteMemoryResponse } from "@/server/modules/memory/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const DELETE = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  route(
    async () =>
      await deleteMemoryResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
