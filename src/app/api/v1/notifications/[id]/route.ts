/** Marks one notification read or dismissed. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { actOnNotificationResponse } from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await actOnNotificationResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
