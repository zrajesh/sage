/** Edits or closes one risk. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { updateRiskResponse } from "@/server/modules/projects/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; riskId: string }> };

export const PATCH = (request: Request, { params }: Context) =>
  route(async () => {
    const { id, riskId } = await params;
    return await updateRiskResponse({
      request,
      userId: await ownerOf(request),
      projectId: id,
      riskId,
    });
  })(request);
