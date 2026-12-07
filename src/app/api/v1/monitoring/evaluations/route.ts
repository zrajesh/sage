/** Starts a smoke evaluation on the model routes (ADV-6, ADR-094); JSON or the screen's form. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { startSmokeEvaluationResponse } from "@/server/modules/monitoring/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = (request: Request) =>
  route(
    async () => await startSmokeEvaluationResponse({ request, userId: await ownerOf(request) }),
  )(request);
