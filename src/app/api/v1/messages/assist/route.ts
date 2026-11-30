/** Summarize a message shared from another app, or draft a reply for the owner to send. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { assistResponse } from "@/server/modules/messages/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = (request: Request) =>
  route(async () => await assistResponse({ request, userId: await ownerOf(request) }))(request);
