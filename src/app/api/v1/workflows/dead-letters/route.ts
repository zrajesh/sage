/** The owner's dead-letter list: background work whose retries ran out. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listDeadLettersResponse } from "@/server/modules/workflows/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => await listDeadLettersResponse({ userId: await ownerOf(request) }))(request);
