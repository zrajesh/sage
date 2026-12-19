/** Repositories the GitHub account can see, and which of them Sage may read or write (GH-1, GH-4). */
import { ownerOf, recentOwnerOf } from "@/server/modules/access/endpoints";
import {
  listRepositoriesResponse,
  setRepositoryAccessResponse,
} from "@/server/modules/github/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listRepositoriesResponse({ request, userId: await ownerOf(request) }),
);

export const PUT = route(
  async (request) =>
    await setRepositoryAccessResponse({ request, userId: await recentOwnerOf(request) }),
);
