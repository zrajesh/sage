/** Owner settings kept on the profile: the autonomy level (PRO-4). */
import { ownerOf, recentOwnerOf } from "@/server/modules/access/endpoints";
import { getProfileResponse, updateProfileResponse } from "@/server/modules/suggestions/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await getProfileResponse({ userId: await ownerOf(request) }))(request);

export const PATCH = (request: Request) =>
  route(async () => await updateProfileResponse({ request, userId: await recentOwnerOf(request) }))(
    request,
  );
