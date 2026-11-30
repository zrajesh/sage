/** Daily cron (architecture 02 and 07 section 2): plans automation runs and runs due work. */
import { isCronCaller } from "@/server/modules/automations/cron-auth";
import { getConfig } from "@/server/platform/config/config";
import { errors } from "@/server/platform/http/api-error";
import { route } from "@/server/platform/http/handler";
import { reconcileAndDispatch } from "@/workflows/dispatcher";

export const dynamic = "force-dynamic";

export const GET = route(async (request: Request) => {
  if (!isCronCaller(request.headers.get("authorization"), getConfig().cronSecret)) {
    throw errors.unauthenticated();
  }
  const { owners, planned } = await reconcileAndDispatch();
  return Response.json({ owners, planned });
});
