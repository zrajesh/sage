/** Notification rules, preferences (quiet hours, daily limit, email address) and device count. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  getNotificationSettingsResponse,
  updatePreferencesResponse,
} from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await getNotificationSettingsResponse({ userId: await ownerOf(request) }))(
    request,
  );

export const PATCH = (request: Request) =>
  route(async () => await updatePreferencesResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
