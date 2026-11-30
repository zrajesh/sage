/** Marks every unread notification read. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { markAllReadResponse } from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = (request: Request) =>
  route(async () => await markAllReadResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
