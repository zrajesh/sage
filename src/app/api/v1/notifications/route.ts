/** Lists the owner's inbox (filters: all or unread, type, priority) with the unread count. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listNotificationsResponse } from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listNotificationsResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
