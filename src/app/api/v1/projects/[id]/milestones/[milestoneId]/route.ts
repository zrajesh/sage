/** Edits, completes, reopens and removes one milestone. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  deleteMilestoneResponse,
  updateMilestoneResponse,
} from "@/server/modules/projects/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; milestoneId: string }> };

export const PATCH = (request: Request, { params }: Context) =>
  route(async () => {
    const { id, milestoneId } = await params;
    return await updateMilestoneResponse({
      request,
      userId: await ownerOf(request),
      projectId: id,
      milestoneId,
    });
  })(request);

export const DELETE = (request: Request, { params }: Context) =>
  route(async () => {
    const { id, milestoneId } = await params;
    return await deleteMilestoneResponse({
      request,
      userId: await ownerOf(request),
      projectId: id,
      milestoneId,
    });
  })(request);
