/** Recent GitHub events for chosen repositories: pull requests and issues opened, failed checks (GH-3). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listGithubEventsResponse } from "@/server/modules/github/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listGithubEventsResponse({ request, userId: await ownerOf(request) }),
);
