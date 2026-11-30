/** Reads one run's detail: header, timing, tokens, models and the approvals it asked for. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { getRunResponse } from "@/server/modules/usage/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () => await getRunResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);
