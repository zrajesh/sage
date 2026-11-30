/** Changes one notification type's rule (channels, threshold, cooldown, mute). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { updateRuleResponse } from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ type: string }> };

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await updateRuleResponse({
        request,
        userId: await ownerOf(request),
        type: (await params).type,
      }),
  )(request);
