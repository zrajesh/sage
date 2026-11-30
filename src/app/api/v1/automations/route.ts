/** Lists the owner's automations and creates a draft. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  createAutomationResponse,
  listAutomationsResponse,
} from "@/server/modules/automations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listAutomationsResponse({ userId: await ownerOf(request) }))(request);

export const POST = (request: Request) =>
  route(async () => await createAutomationResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
