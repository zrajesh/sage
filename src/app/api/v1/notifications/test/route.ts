/** Sends a test notification through every channel the owner has on. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { sendTestResponse } from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = (request: Request) =>
  route(async () => await sendTestResponse({ request, userId: await ownerOf(request) }))(request);
