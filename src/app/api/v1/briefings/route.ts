/** The owner's latest briefing of a kind, and generating the current one. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  generateBriefingResponse,
  latestBriefingResponse,
} from "@/server/modules/briefings/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await latestBriefingResponse({ request, userId: await ownerOf(request) }))(
    request,
  );

export const POST = (request: Request) =>
  route(async () => await generateBriefingResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
