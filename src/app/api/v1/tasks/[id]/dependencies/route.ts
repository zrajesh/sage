/** Makes one task wait for another. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { addDependencyResponse } from "@/server/modules/tasks/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await addDependencyResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
