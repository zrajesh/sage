/** Removes one dependency of a task. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { removeDependencyResponse } from "@/server/modules/tasks/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; dependsOnId: string }> };

export const DELETE = (request: Request, { params }: Context) =>
  route(async () => {
    const { id, dependsOnId } = await params;
    return await removeDependencyResponse({
      request,
      userId: await ownerOf(request),
      id,
      dependsOnId,
    });
  })(request);
