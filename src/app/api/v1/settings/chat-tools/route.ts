/** The chat tools with the owner's mode for each (TSK-6, CHAT-6; ADR-130). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { getChatToolsResponse } from "@/server/modules/chat/tool-catalog";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await getChatToolsResponse({ userId: await ownerOf(request) }))(request);
