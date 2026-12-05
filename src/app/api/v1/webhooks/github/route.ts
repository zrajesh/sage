/** GitHub webhooks (architecture 02 and 06): signed deliveries instead of a session and origin check. */
import { githubWebhookResponse } from "@/server/modules/github/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(async (request) => await githubWebhookResponse(request));
