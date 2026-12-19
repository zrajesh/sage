/** The sites Sage may open during background work (ADV-3, ADR-087). */
import { ownerOf, recentOwnerOf } from "@/server/modules/access/endpoints";
import {
  getBrowserSitesResponse,
  setBrowserSitesResponse,
} from "@/server/modules/sandbox/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await getBrowserSitesResponse({ userId: await ownerOf(request) }))(request);

export const PUT = (request: Request) =>
  route(
    async () => await setBrowserSitesResponse({ request, userId: await recentOwnerOf(request) }),
  )(request);
