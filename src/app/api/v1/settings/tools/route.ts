/** The sandbox and browser tools with the owner's mode for each (ADV-3, ADV-4; ADR-088). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { getSandboxToolsResponse } from "@/server/modules/sandbox/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await getSandboxToolsResponse({ userId: await ownerOf(request) }))(request);
