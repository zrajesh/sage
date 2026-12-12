/** The owner's profile in Settings: name, role, time zone, working hours, answer style. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  getOwnerProfileResponse,
  updateOwnerProfileResponse,
} from "@/server/modules/access/profile-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await getOwnerProfileResponse({ userId: await ownerOf(request) }))(request);

export const PATCH = (request: Request) =>
  route(async () => await updateOwnerProfileResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
