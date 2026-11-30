/** Turns one task into a milestone of its project and archives the task (ADR-034). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { convertTaskResponse } from "@/server/modules/tasks/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await convertTaskResponse({ request, userId: await ownerOf(request), id: (await params).id }),
  )(request);
