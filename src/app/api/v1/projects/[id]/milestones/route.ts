/** Adds a milestone to a project. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { addMilestoneResponse } from "@/server/modules/projects/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await addMilestoneResponse({
        request,
        userId: await ownerOf(request),
        projectId: (await params).id,
      }),
  )(request);
