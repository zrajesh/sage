/** Adds or removes this device's browser push subscription. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  addPushDeviceResponse,
  removePushDeviceResponse,
} from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = (request: Request) =>
  route(async () => await addPushDeviceResponse({ request, userId: await ownerOf(request) }))(
    request,
  );

export const DELETE = (request: Request) =>
  route(async () => await removePushDeviceResponse({ request, userId: await ownerOf(request) }))(
    request,
  );
